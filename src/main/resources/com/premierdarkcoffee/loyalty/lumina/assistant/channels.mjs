export function stopPending(db, company) {
  db.run('DELETE FROM assistant_waiting WHERE thread_id IN (SELECT id FROM assistant_threads WHERE company_id=?)',company);
  db.run('DELETE FROM assistant_team_turns WHERE thread_id IN (SELECT id FROM assistant_threads WHERE company_id=?)',company);
  db.run('DELETE FROM agenda_drafts WHERE thread_id IN (SELECT id FROM assistant_threads WHERE company_id=?)',company);
  db.run(`UPDATE assistant_messages SET state='SKIPPED',claim=NULL WHERE state IN ('PENDING','WORKING')
    AND thread_id IN (SELECT id FROM assistant_threads WHERE company_id=?)`,company);
}

// Also called just before a new agreement, if the daily cutoff passed
// while the worker was asleep. An expired channel must not restart by itself.
export function pauseEnded(db,id,plan){
  if(!plan.tracked)return;
  if(!plan.whatsapp&&db.get('SELECT 1 FROM assistant_profiles WHERE company_id=? AND enabled_since IS NOT NULL',id)){
    stopPending(db,id);
    db.run('UPDATE assistant_profiles SET enabled_since=NULL,revision=revision+1 WHERE company_id=?',id);
  }
  if(!plan.web)db.run('UPDATE assistant_web_sites SET enabled=0,version=version+1 WHERE company_id=? AND enabled=1',id);
}
