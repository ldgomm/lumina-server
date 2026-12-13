import { rates } from '../memberships/rates.mjs';
import { contentKind } from '../content/service-options.mjs';
import { localDay } from '../shared/domain.mjs';

export const videoStart='2026-12-01',videoEnd='2026-12-31',videoUnitMinor=rates.SOCIAL.unit;
export const decemberVideoDay=day=>typeof day==='string' && day>=videoStart && day<=videoEnd;
export const videoPromotionOpen=(day=localDay())=>day>='2026-11-01' && day<=videoEnd;
export const socialVideo=(channel,service)=>channel==='SOCIAL' && contentKind(service)==='VIDEO';
export const videoTerms='Cada video realizado del 1 al 31 de diciembre de 2026 cuesta $10. El total depende de cuántos videos se realicen. Cualquier trabajo fuera de diciembre requiere acordar su precio.';
export const promoUnits="coalesce((SELECT v.units FROM december_video_orders v WHERE v.request_id=r.id),r.quantity)";

export function fixedPackagePrice(plan){
  if(plan.term!=='ONE_OFF' || plan.wallet!=='NONE' || !plan.items?.length)return null;
  if(!plan.items.every(item=>['VIDEO','IDENTITY'].includes(contentKind(item.service))))return null;
  return plan.items.reduce((sum,item)=>sum+item.quantity*(item.service==='IDENTITY'?rates.BRAND.unit:videoUnitMinor),0);
}
