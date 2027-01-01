import {createHash} from 'node:crypto';
import {event,localDay,now,requireThat} from '../shared/domain.mjs';

// cost is the provider's integer nanodollar amount. Price each call at the
// rate locked on authorization. Aggregate in hundredths of a nanodollar
// before dividing. All Terra rates are multiples of half a nanodollar.
export const terraPercent=137;
export const spendSum='coalesce(sum(cost*rate_percent),0)/100.0';
export const priceFor=(cost,percent)=>cost*percent/100;

const million=new Intl.NumberFormat('es-EC',{minimumFractionDigits:2,maximumFractionDigits:4,useGrouping:false});
export function rateText(percent){
  const price=n=>'$'+million.format(priceFor(n,percent));
  return 'Tarifa de Lúmina para GPT-6.1 Terra por millón de tokens en USD. Entrada '+price(1)+
    ', salida '+price(5)+', lectura en caché '+price(.05)+', escritura por 30 minutos '+price(1.25)+
    ' o por 12 horas '+price(2.50)+'. Con más de 272.000 tokens de entrada se duplican la entrada y la caché, y la salida cuesta '+
    price(7.5)+'. Audio $0,0045 por minuto.';
}

// An unbilled estimate follows the published price. A paid contract
// predating this rate keeps its original price until its owner opts in.
export function agreementRate(db,company,id){
  return id?db.get('SELECT rate_percent FROM assistant_terra_terms WHERE company_id=? AND agreement_id=?',company,id)?.rate_percent??100:terraPercent;
}
export function recordRate(db,actor,id,terms,fingerprint,at){
  db.run(`INSERT INTO assistant_terra_terms(company_id,agreement_id,owner_id,accepted_at,terms,fingerprint,rate_percent)
    VALUES(?,?,?,?,?,?,?)`,actor.company_id,id,actor.id,at,terms,fingerprint,terraPercent);
}
export function rateOffer(actor,agreement,day){
  const consent='Acepto la nueva tarifa de consumo para las próximas solicitudes de mi negocio, incluidas las pruebas de ficha.';
  const terms=rateText(terraPercent)+' '+consent+' La comisión mensual y el consumo ya registrado se conservan.';
  const fingerprint=createHash('sha256').update(JSON.stringify(['terra-v2',actor.company_id,actor.id,actor.revision,agreement,day,terms])).digest('hex');
  return {agreement,consent,terms,fingerprint};
}
// Called inside the owner controls transaction, with the account and
// company already checked. Existing agreements and earlier calls stay intact.
export function acceptRate(db,actor,data){
  const day=localDay(),company=actor.company_id;
  const row=db.get(`SELECT a.id FROM assistant_agreements a
    WHERE a.company_id=? AND a.id=? AND a.starts_on<=? AND (a.stops_before IS NULL OR a.stops_before>?)
    AND EXISTS(SELECT 1 FROM assistant_metered_channels m WHERE m.company_id=a.company_id AND m.agreement_id=a.id)`,
    company,data.plan_key||'',day,day);
  requireThat(row&&agreementRate(db,company,row.id)===100,'Actualiza la página para revisar la tarifa vigente.',409);
  const offer=rateOffer(actor,row.id,day);
  requireThat(data.consent==='yes','Confirma que aceptas la nueva tarifa de consumo.');
  requireThat(data.fingerprint===offer.fingerprint,'La oferta cambió. Vuelve a revisarla.',409);
  recordRate(db,actor,row.id,offer.terms,offer.fingerprint,now());
  event(db,actor,company,'SERVICE','AI','TARIFA_TERRA_ACEPTADA',row.id,'AI');
  return '/assistant/usage';
}
