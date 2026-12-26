import assert from 'node:assert/strict';
import app from '../staging/ordinary-fictional-entrypoint-draft.mjs';
const request=new Request('https://fictional.example/v1/me');
for(const env of [{},{ORDINARY_STAGING_ONLY:'fictional-ordinary-staging'},{ORDINARY_STAGING_DATASET:'disposable-fictional-v1'},
 {ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-v1'},
 {ORDINARY_STAGING_DATASET:'disposable-fictional-equal-cycle-v4'},
 {ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-equal-cycle-v4'}]){
 assert.equal((await app.fetch(request,env)).status,503);
 await app.scheduled({},env);
}
console.log('ORDINARY_FICTIONAL_ENTRYPOINT_FAIL_CLOSED_PASS');
