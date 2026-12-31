// Customer-side detection on one static fragment. No value, excerpt, offset
// or count leaves this function. An empty list does not certify safe text.
function classifyFlokyLiteral(text, enabled) {
  'use strict';
  if (typeof text !== 'string' || text.length > 65536 || /\x00/.test(text)) return null;

  // Normalize full-width ASCII punctuation, letters and digits locally. Do
  // not evaluate escapes, interpolate, decode payloads or call other services.
  text = text.replace(/[\uff01-\uff5e]/g, function (c) {
    return String.fromCharCode(c.charCodeAt(0) - 65248);
  });
  if (/\{\{|\$\{/.test(text)) return null;

  function credential() {
    if (/-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/.test(text) ||
        /\bbearer[ \t]{1,16}[a-z0-9._~+\/-]{8}/i.test(text) ||
        /\bauthorization["']?[ \t]{0,16}[:=][ \t]{0,16}["']?basic[ \t]{1,16}[a-z0-9+\/]{4}/i.test(text) ||
        /\bbasic[ \t]{1,16}[a-z0-9+\/]{6,1024}={1,2}(?![a-z0-9+\/=])/i.test(text) ||
        /\beyJ[A-Za-z0-9_-]{5,1021}\.[A-Za-z0-9_-]{8,4096}\.[A-Za-z0-9_-]{8}/.test(text) ||
        /\b(?:(?:gh[pousr]_|github_pat_|xox[baprs]-|sk-(?:proj-)?|sk_live_)[A-Za-z0-9_-]{16}|(?:AKIA|ASIA)[A-Z0-9]{16}\b)/.test(text)) return true;
    // Require a value after a recognized key. Ordinary references to an API
    // key, a masked placeholder or a password reset do not establish a leak.
    var pair = /(?:^|[^\w])(?:(?:x[-_ ])?api[-_ ]?key|(?:access|refresh|auth|id)[-_ ]?token|token|client[-_ ]?secret|secret|password|passwd|pwd|비밀번호|비번|인증키|액세스[ ]?토큰|API[ ]?키)["']?[ \t]{0,16}[:=][ \t]{0,16}["']?([^\s"'&,;<>\[\]{}]{1,128})/gi;
    var match;
    while ((match = pair.exec(text))) {
      if (!/^(?:null|undefined|false|true|redacted|masked|[*•]+)$/i.test(match[1])) return true;
    }
    return false;
  }

  function email() {
    // Split the bounded domain candidate into labels to avoid overlapping
    // unbounded regex repetitions on long dotted text.
    var address = /(?:^|[^a-z0-9._%+-])([a-z0-9._%+-]{1,64})@([a-z0-9.-]{3,254})(?![a-z0-9.-])/gi;
    var match, labels, i;
    while ((match = address.exec(text))) {
      if (/^\.|\.$|\.\./.test(match[1])) continue;
      labels = match[2].replace(/\.$/, '').split('.');
      if (labels.length < 2 || !/^[a-z]{2,63}$/i.test(labels.pop())) continue;
      for (i = 0; i < labels.length; i++) {
        if (!labels[i] || labels[i].length > 63 || /^-|-$/.test(labels[i])) break;
      }
      if (i === labels.length) return true;
    }
    return false;
  }

  function phone() {
    // Korean mobiles and area codes, plus explicit international formats.
    return /(?:^|[^\d+])(?:0|\+82[ .-]?)(?:10[ .-]?\d{4}|(?:1[16789]|2|3[1-3]|4[1-4]|5[1-5]|6[1-4]|70)[ .-]?\d{3,4})[ .-]?\d{4}(?!\d)/.test(text) ||
      /\+1[ .-]?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}(?!\d)/.test(text) ||
      /\+(?!82|1)[2-9](?:[ .-]?\d){8,14}(?![ .-]?\d)/.test(text);
  }

  function personal() {
    // Korean resident/foreigner registration number shape and birthday
    // plausibility only. No identity or issuance check is attempted.
    var rrn = /(?:^|\D)(\d{2})(\d{2})(\d{2})[ -]?([1-8])\d{6}(?!\d)/g;
    var match, year, month, day, days;
    while ((match = rrn.exec(text))) {
      year = (/[3478]/.test(match[4]) ? 2000 : 1900) + Number(match[1]);
      month = Number(match[2]);
      day = Number(match[3]);
      days = [0,31,year % 4 === 0 && year !== 1900 ? 29 : 28,31,30,31,30,31,31,30,31,30,31];
      if (month >= 1 && month <= 12 && day >= 1 && day <= days[month]) return true;
    }
    return false;
  }

  function financial() {
    // Common payment card candidates. Check digit count and the Luhn
    // checksum to avoid flagging every long ticket or timestamp.
    var card = /(?:^|\D)([2-6](?:[ -]?\d){12,18})(?![ -]?\d)/g;
    var match, digits, i, sum, n, twice;
    while ((match = card.exec(text))) {
      digits = match[1].replace(/[ -]/g, '');
      if (/^(\d)\1+$/.test(digits)) continue;
      sum = 0;
      twice = false;
      for (i = digits.length - 1; i >= 0; i--) {
        n = digits.charCodeAt(i) - 48;
        if (twice) n *= 2;
        sum += n > 9 ? n - 9 : n;
        twice = !twice;
      }
      if (sum % 10 === 0) return true;
    }
    return false;
  }

  function wallet() {
    // An address-shaped EVM literal, not proof of ownership or checksum.
    // A labelled QA placeholder is distinct from an arbitrary address field.
    return /\b0x[0-9a-f]{40}\b/i.test(text) ||
      /(?:^|[^\w])(?:wallet(?:[-_ ]?address)?|address|지갑[ ]?주소)["']?[ \t]{0,16}[:=][ \t]{0,16}["']?SIMULATED_(?:WALLET_)?ADDRESS_[a-z0-9_]{1,48}\b/i.test(text);
  }

  function rpc() {
    // Keep URL recognition local to labelled values. A generic "endpoint"
    // alone does not identify RPC, and a mention of RPC elsewhere in a
    // message must not turn an unrelated documentation link into a hit.
    var key = /(?:^|[^\w])((?:eth(?:ereum)?[-_ ]?)?(?:json[-_ ]?)?rpc(?:[-_ ]?(?:url|endpoint|주소))?|endpoint)["']?[ \t]{0,16}[:=][ \t]{0,16}["']?(?:https?|wss?):\/\/([a-z0-9.-]{1,253})(?::(\d{1,5}))?(?=$|[\/?#\s"'<>,;|)}\]])/gi;
    var m, host, labels, i;
    while ((m = key.exec(text))) {
      if (m[3] && (+m[3] < 1 || +m[3] > 65535)) continue;
      host = m[2].toLowerCase();
      if (m[1].toLowerCase() === 'endpoint' && !/(^|[.-])rpc([.-]|$)/.test(host)) continue;
      if (host === 'localhost') return true;
      labels = host.split('.');
      if (/^[0-9.]+$/.test(host)) {
        if (labels.length === 4 && labels.every(function (n) {
          return /^(?:0|[1-9]\d{0,2})$/.test(n) && +n <= 255;
        })) return true;
        continue;
      }
      if (labels.length < 2 || !/^[a-z]{2,63}$/.test(labels.pop())) continue;
      for (i = 0; i < labels.length; i++) {
        if (!labels[i] || labels[i].length > 63 || /^-|-$/.test(labels[i])) break;
      }
      if (i === labels.length) return true;
    }
    return false;
  }

  var classes = [];
  if (credential()) classes.push('credential');
  if (email() || phone()) classes.push('contact');
  if (personal()) classes.push('personal');
  if (financial()) classes.push('financial');
  if ((!enabled || enabled.wallet_address) && wallet()) classes.push('wallet_address');
  if ((!enabled || enabled.rpc_endpoint) && rpc()) classes.push('rpc_endpoint');
  return classes;
}
