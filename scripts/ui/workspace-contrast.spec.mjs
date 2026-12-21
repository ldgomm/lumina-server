import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

import {readable} from './render-contrast.mjs';

await workspaceBrowser(async({page,world,actor,business,agencyUser,visit,theme,fit})=>{
  const req=world.db.get('SELECT id FROM requests WHERE company_id=? LIMIT 1',business.id);
  const samples=[
    ['/home','.task-panel .task-action'],
    ['/wallet','.setup-step .setup-action'],
    ['/wallet?section=design','.studio-preview-controls>summary span','#studioSimulationStatus'],
    ['/wallet?section=sales','.counter-steps li:nth-child(2)>span','.counter-steps li.current>span'],
    ['/wallet?section=programs','.promotion-status button[aria-pressed=true] span','#promotionListCount'],
    ['/wallet?section=walletHealth','.wh-card-head h3','.wh-card>p','.wh-dates dd','.wh-provider','.wh-connection .eyebrow'],
    ['/attention','.workday-hint'],
    ['/requests/cases/work/'+req.id,'.case-inbox>.inbox-back'],
    ['/content','.work-record .request-record-meta'],
    ['/plans','.rate-assistant .rate-inside p','.rate-assistant .rate-access',
      '.rate-assistant .rate-cta','.rate-channel-links a:not(.rate-cta)'],
    ['/plans/new','.offer-progress [aria-current=step]','.offer-progress li:nth-child(2)','.offer-area-tabs button[aria-pressed=true]','.offer-service-group>p','.offer-service-row small'],
    ['/dashboard','.inbox-row-actions .inbox-work-action','.inbox-row-actions .inbox-reply'],
  ];
  await visit('/home');
  for(const [mode,material] of [['dark','tinted'],['light','glass']]){
    await theme(mode,material);
    for(const [path,...selectors] of samples){
      await actor(['/dashboard','/plans/new'].includes(path)?agencyUser:business.client);
      await visit(path);
      for(const selector of selectors)await readable(page,selector);
      await fit();
    }
  }
});
console.log('RESULTADO=CONTRASTE_INTERFAZ_OK');
