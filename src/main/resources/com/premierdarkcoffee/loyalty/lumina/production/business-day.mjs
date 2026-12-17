import { requestAccessSql } from '../access/content-policy.mjs';
import { pendingCorrections } from '../content/corrections.mjs';
import { can, requireBusinessActor } from '../access/accounts.mjs';
import { now, zone } from '../shared/domain.mjs';

const hour=new Intl.DateTimeFormat('es-EC',{timeZone:zone,hour:'2-digit',hourCycle:'h23'});
export function greeting(name,instant=new Date()){
  const h=Number(hour.format(instant));
  const text=h<5||h>=19?'Buenas noches':h<12?'Buenos días':'Buenas tardes';
  const first=name.trim().split(/\s+/u)[0];
  return first?text+', '+first:text;
}

// Keep the number and the visible appointments on exactly the same permissions and clock.
export function dayVisits(db,actor,companyId){
  if(actor.kind!=='AGENCY')requireBusinessActor(actor,{id:companyId});
  const policy=requestAccessSql(actor);
  return db.all(`SELECT v.starts_at,v.place,r.id,r.title,count(*) OVER() AS total
    FROM visits v JOIN requests r ON r.company_id=v.company_id AND r.id=v.request_id
    WHERE v.company_id=? AND ${policy.sql} AND v.status='SCHEDULED' AND r.status<>'CANCELLED' AND v.starts_at>=?
    ORDER BY v.starts_at,v.id LIMIT 3`,companyId,...policy.params,now());
}

// Only public descriptions of work events. Do not expose audit details, contacts or prices.
const labels={
  SOLICITUD_RECIBIDA:'Creó una solicitud', VISITA_PROGRAMADA:'Agendó una grabación',
  VISITA_REALIZADA:'Completó la grabación', VISITA_CANCELADA:'Canceló la grabación',
  PIEZA_CREADA:'Creó una pieza', PIEZA_REVIEW:'Envió una entrega a revisión',
  PIEZA_APROBADA:'Aprobó una entrega', CAMBIOS_SOLICITADOS:'Pidió cambios',
  PIEZA_DELIVERED:'Entregó la versión final', PUBLICACIÓN_REGISTRADA:'Registró una publicación',
  EVIDENCIA_ADJUNTADA:'Adjuntó un archivo', ESTADO_PRODUCTION:'Inició la producción',
  TARIFA_ACEPTADA:'Confirmó un servicio'
};

export function dayActivity(db,actor,companyId,overview){
  requireBusinessActor(actor,{id:companyId});
  const policy=requestAccessSql(actor);
  const allowed=Object.keys(labels).filter(k=>k!=='TARIFA_ACEPTADA'||actor.kind==='OWNER');
  const activity=db.all(`SELECT r.id,r.title,a.action,a.happened_at,
      CASE WHEN u.kind='AGENCY' THEN 'Lúmina' ELSE a.actor_name END AS person
    FROM audit a JOIN requests r ON r.company_id=a.company_id AND r.id=a.subject_id
    JOIN accounts u ON u.id=a.actor_id AND (u.kind='AGENCY' OR u.company_id=r.company_id)
    WHERE a.company_id=? AND a.subject='REQUEST' AND ${policy.sql}
      AND a.action IN (${allowed.map(()=>'?').join(',')})
      AND NOT (?='OWNER' AND a.action='SOLICITUD_RECIBIDA' AND EXISTS (
        SELECT 1 FROM service_agreements sa WHERE sa.id=r.id AND sa.company_id=r.company_id))
      AND NOT EXISTS (SELECT 1 FROM inbox_folders f WHERE f.company_id=r.company_id
        AND f.item_id=r.id AND f.kind='work' AND f.side='BUSINESS' AND f.folder<>'inbox')
    ORDER BY a.happened_at DESC,a.seq DESC LIMIT 5`,companyId,...policy.params,...allowed,actor.kind)
    .map(row=>({...row,action:labels[row.action]}));
  const pieces=db.all(`SELECT p.id,p.request_id,p.title,p.service,p.status,r.title AS project,
      (SELECT CASE WHEN f.media_type LIKE 'video/%' OR f.media_type LIKE 'image/%' THEN f.id END
        FROM content_files f WHERE f.company_id=p.company_id AND f.piece_id=p.id
        ORDER BY f.created_at DESC,f.version DESC,f.id DESC LIMIT 1) AS studio_file
    FROM pieces p JOIN requests r ON r.company_id=p.company_id AND r.id=p.request_id
    WHERE p.company_id=? AND ${policy.sql} AND p.status IN ('REVIEW','APPROVED','PRODUCTION')
      AND r.status NOT IN ('CANCELLED','DELIVERED')
    ORDER BY CASE p.status WHEN 'REVIEW' THEN 0 WHEN 'APPROVED' THEN 1 ELSE 2 END,p.created_at,p.id
    LIMIT 4`,companyId,...policy.params);
  // Viewing an item is not permission to approve it. Use the same decisions as Pendientes.
  const reviewable=new Set(overview.reviews.map(r=>r.id));
  const reviewCount=overview.reviews.reduce((n,r)=>n+r.in_review,0);
  const videoReviews=overview.reviews.reduce((n,r)=>n+(r.channel==='SOCIAL'?r.review_videos:0),0);
  const pending=can(actor,'SOCIAL')?pendingCorrections(db,actor,{id:companyId}):0;
  return {activity,reviewCount,videoReviews,pending,pieces:pieces.map(p=>({...p,canReview:p.status==='REVIEW'&&reviewable.has(p.request_id)}))};
}
