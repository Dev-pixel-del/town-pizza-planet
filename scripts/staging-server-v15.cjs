'use strict';
const {checkStaging}=require('../src/db/reliabilityV152');
checkStaging(process.env);
if(process.env.TPP_STAGING!=='1')throw Error('Staging flag required');
for(const key of ['OWNER_PHONE','STORE_PHONE','WEBHOOK_NOTIFIER_URL','WEBHOOK_NOTIFIER_SECRET','RENDER','RENDER_SERVICE_ID','RENDER_EXTERNAL_URL','TPP_LOCAL_OSRM_URL'])process.env[key]='';
require('../src/server');
