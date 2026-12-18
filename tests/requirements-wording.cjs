// Follow-up after the DVT pass. Preserve IDs, reference rules and all other wording.
module.exports=require('./requirements-dvt.cjs').slice(16).map(row=>({
  ...row,text:row.text.replace('표준 변경 요청(Change Request)','변경 요청(change_request 테이블)')
}));
