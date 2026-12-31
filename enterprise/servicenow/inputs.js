// ServiceNow V2 parameters are JSON, sometimes Base64 or Base64 + GZIP.
// Keep the decoder ES5-compatible. No Java interop, outbound requests or script execution.
function readFlokyInputs(raw, budget, logic) {
    function requireValid(ok) {
        if (!ok) throw Error('invalid');
    }

    function base64(text) {
        var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
        var bytes = [], bits = 0, rest = 0, i, value;
        requireValid(text.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(text));
        for (i = 0; i < text.length && text.charAt(i) !== '='; i++) {
            value = alphabet.indexOf(text.charAt(i));
            rest = (rest << 6) | value;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                bytes.push((rest >>> bits) & 255);
            }
        }
        requireValid((rest & ((1 << bits) - 1)) === 0);
        return bytes;
    }

    function utf8(bytes) {
        var text = '', i;
        for (i = 0; i < bytes.length; i++) {
            text += '%' + (256 + bytes[i]).toString(16).slice(1);
        }
        return decodeURIComponent(text);
    }

    // RFC 1951 and 1952. Accept one GZIP member without optional headers.
    // Never allocate from a declared size. Check both declared and actual lengths.
    function gunzip(bytes) {
        var end = bytes.length - 8, position = 80, output = [], blocks = 0;
        requireValid(end > 10 && bytes[2] === 8 && bytes[3] === 0);
        function word(at) {
            return (bytes[at] | bytes[at + 1] << 8 | bytes[at + 2] << 16 | bytes[at + 3] << 24) >>> 0;
        }
        var size = word(end + 4);
        requireValid(size > 0 && size <= 131072 && size <= budget.left);
        budget.left -= size;

        function read(n) {
            var at = position >>> 3, shift = position & 7;
            position += n;
            requireValid(position <= end * 8);
            var buffer = bytes[at] | bytes[at + 1] << 8 | bytes[at + 2] << 16;
            return (buffer >>> shift) & ((1 << n) - 1);
        }

        // Canonical Huffman codes, read in transmission order (MSB first).
        function decoder(lengths, allowSingle) {
            var counts = [], codes = [], next = [], code = 0, max = 0, i, len;
            for (i = 0; i <= 15; i++) counts[i] = 0;
            for (i = 0; i < lengths.length; i++) {
                len = lengths[i];
                if (len > 0) {
                    counts[len]++;
                    max = Math.max(max, len);
                }
            }
            for (i = 1; i <= max; i++) {
                code = (code + counts[i - 1]) << 1;
                requireValid(code + counts[i] <= (1 << i));
                next[i] = code;
                codes[i] = [];
            }
            requireValid((allowSingle && max <= 1) || code + counts[max] === (1 << max));
            for (i = 0; i < lengths.length; i++) {
                len = lengths[i];
                if (len) codes[len][next[len]++] = i;
            }
            return function () {
                var key = 0, width;
                for (width = 1; width <= max; width++) {
                    key = (key << 1) | read(1);
                    if (codes[width][key] !== undefined) return codes[width][key];
                }
                throw Error('code');
            };
        }

        function compressed(type) {
            var lengths = [], distances = [], i, sym, n, value;
            if (type === 1) {
                for (i = 0; i < 288; i++) lengths.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
                for (i = 0; i < 32; i++) distances.push(5);
            } else {
                var nl = 257 + read(5), nd = 1 + read(5), nc = 4 + read(4);
                requireValid(nl <= 286 && nd <= 30);
                var order = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15], widths = [];
                for (i = 0; i < nc; i++) widths[order[i]] = read(3);
                var lengthSymbol = decoder(widths, false);
                while (lengths.length < nl + nd) {
                    sym = lengthSymbol();
                    if (sym < 16) {
                        lengths.push(sym);
                    } else {
                        requireValid(sym !== 16 || lengths.length > 0);
                        n = sym === 16 ? 3 + read(2) : sym === 17 ? 3 + read(3) : 11 + read(7);
                        value = sym === 16 ? lengths[lengths.length - 1] : 0;
                        while (n-- > 0) lengths.push(value);
                    }
                }
                requireValid(lengths.length === nl + nd && lengths[256] > 0);
                distances = lengths.splice(nl);
            }
            var literal = decoder(lengths, true), distance = decoder(distances, true);
            var base = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
            while ((sym = literal()) !== 256) {
                requireValid(sym <= 285 && output.length < size);
                if (sym < 256) {
                    output.push(sym);
                } else {
                    i = sym - 257;
                    n = base[i] + read(i < 8 || i === 28 ? 0 : (i >> 2) - 1);
                    var d = distance(), extra = (d >> 1) - 1;
                    requireValid(d <= 29);
                    var offset = d < 4 ? d + 1 : 1 + ((2 + (d & 1)) << extra) + read(extra);
                    requireValid(offset <= output.length && output.length + n <= size);
                    while (n-- > 0) output.push(output[output.length - offset]);
                }
            }
        }
        var last, type, count, crc = -1, j, k;
        do {
            requireValid(++blocks <= 64);
            last = read(1);
            type = read(2);
            requireValid(type < 3);
            if (type === 0) {
                position = (position + 7) & ~7;
                count = read(16);
                requireValid((count ^ read(16)) === 65535 && output.length + count <= size);
                while (count-- > 0) output.push(read(8));
            } else {
                compressed(type);
            }
        } while (!last);
        requireValid(Math.ceil(position / 8) === end && output.length === size);
        for (j = 0; j < size; j++) {
            crc ^= output[j];
            for (k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
        }
        requireValid((~crc >>> 0) === word(end));
        return output;
    }

    try {
        requireValid(raw && raw.length <= 131072 && raw.length <= budget.left);
        budget.left -= raw.length;
        var text = raw.trim();
        if (!/^[\[{]/.test(text)) {
            var bytes = base64(text.replace(/[\x09-\x0d ]/g, ''));
            text = utf8(bytes[0] === 31 && bytes[1] === 139 ? gunzip(bytes) : bytes).trim();
        }
        var parsed = JSON.parse(text);
        var items = Array.isArray(parsed) ? parsed : parsed.values || parsed.inputs;
        requireValid(Array.isArray(items) && items.length <= 256);
        if (logic && !Array.isArray(parsed)) {
            var own = Object.prototype.hasOwnProperty;
            requireValid(!(own.call(parsed, 'inputs') && own.call(parsed, 'values')));
            Object.keys(parsed).forEach(function (key) {
                if (key === 'inputs' || key === 'values') return;
                if (['variables','outputsToAssign','decisionTableInputs','dynamicInputs','workflowInputs'].indexOf(key) < 0) {
                    logic.unsupported = true;
                    return;
                }
                var extra = parsed[key];
                requireValid(Array.isArray(extra) && extra.length <= 256);
                if (!extra.length) return;
                if (key === 'variables' || key === 'outputsToAssign') logic[key] = extra;
                else logic.unsupported = true;
            });
        }
        for (var i = 0; i < items.length; i++) {
            requireValid(items[i] && typeof items[i] === 'object' && !Array.isArray(items[i]));
        }
        return items;
    } catch (ignored) {
        // Opaque values cannot prove that a field was absent.
        return null;
    }
}
