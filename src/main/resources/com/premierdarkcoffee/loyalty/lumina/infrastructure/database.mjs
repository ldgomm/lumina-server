import { DatabaseSync } from 'node:sqlite';
import { searchText } from '../shared/domain.mjs';
import { homedir } from 'node:os';
import { existsSync, readFileSync, mkdirSync, chmodSync, lstatSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const portalExtensions = ['membership-calendar','subscription-periods','wallet-consent','commercial-prices','courtesy-video','piece-reviews','video-comment-moments','agency-follow-through','rolling-wallet-trial','december-video','retired-offers','wallet-published-offers','wallet-after-trial','workspace-pins','correction-moments','business-assistant','assistant-review','request-inbox','service-rates','browser-alerts','assistant-followup','agenda','assistant-team-return','assistant-web','assistant-plans','assistant-usage','service-pauses','assistant-reply-links','assistant-handoffs','assistant-media','assistant-waiting-media','agenda-details','assistant-spend','assistant-terra','assistant-memory'];

export function dataDirectory() {
  const sourceRoot=fileURLToPath(new URL('../../../../../../../../',import.meta.url));
  if(!process.env.LUMINA_DATA_DIR && !existsSync(join(sourceRoot,'settings.gradle.kts')))throw new Error('Indica la carpeta de datos de esta instalación con LUMINA_DATA_DIR.');
  const folder=resolve(process.env.LUMINA_DATA_DIR || join(sourceRoot,'.lumina-digital','agency'));
  if(!process.env.LUMINA_DATA_DIR && !existsSync(join(folder,"agency.sqlite")) && existsSync(join(homedir(),".lumina-digital","agency","agency.sqlite"))) throw new Error("Hay una instalación local anterior. Define LUMINA_DATA_DIR con su carpeta de datos para abrirla.");
  if(!process.env.LUMINA_DATA_DIR && existsSync(dirname(folder)) && lstatSync(dirname(folder)).isSymbolicLink())throw new Error('La carpeta de datos local debe estar dentro del proyecto.');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const stat = lstatSync(folder);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Selecciona una carpeta de datos privada de Lúmina.');
  const files = readdirSync(folder);
  const known = ['agency.key','agency.sqlite','agency.sqlite-wal','agency.sqlite-shm','migrations','uploads'];
  if (files.some(file => !known.includes(file))) throw new Error('Usa una carpeta exclusiva para los datos de Lúmina.');
  chmodSync(folder, 0o700);
  return folder;
}
export function openDatabase(path) {
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.function('search_text', { deterministic: true }, searchText);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > 12) { db.close(); throw new Error('Esta versión de Lúmina no reconoce el esquema de datos.'); }
  const transaction = (work, deferred = false) => {
    db.exec(deferred ? 'BEGIN' : 'BEGIN IMMEDIATE');
    try {
      const value = work();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  if (version === 0) {
    transaction(() => {
      db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
      db.exec('PRAGMA user_version=1');
    });
  }
  for (const [target,file] of [[2,'002_unified.sql'],[3,'003_onboarding.sql'],[4,'004_packages.sql'],[5,'005_request_contact.sql'],[6,'006_black_friday.sql'],[7,'007_wallet_onboarding.sql'],[8,'008_business_control.sql'],[9,'009_identity_services.sql'],[10,'010_person_contact.sql'],[11,'011_delivery_workspace.sql'],[12,'012_administration.sql']]) {
    if (db.prepare('PRAGMA user_version').get().user_version >= target) continue;
    // One coherent private snapshot of the original database precedes all pending migrations.
    if (version > 0 && path !== ':memory:' && target===version+1) {
      const folder=join(dirname(resolve(path)),'migrations');
      if(!process.env.LUMINA_DATA_DIR && !existsSync(join(folder,"agency.sqlite")) && existsSync(join(homedir(),".lumina-digital","agency","agency.sqlite"))) throw new Error("Hay una instalación local anterior. Define LUMINA_DATA_DIR con su carpeta de datos para abrirla.");
  if(!process.env.LUMINA_DATA_DIR && existsSync(dirname(folder)) && lstatSync(dirname(folder)).isSymbolicLink())throw new Error('La carpeta de datos local debe estar dentro del proyecto.');
  mkdirSync(folder,{recursive:true,mode:0o700});
      const stat=lstatSync(folder);
      if(!stat.isDirectory()||stat.isSymbolicLink()){db.close();throw new Error('Carpeta de respaldo inválida.');}
      chmodSync(folder,0o700);
      const backup=join(folder,'before-v'+target+'-'+randomUUID()+'.sqlite');
      db.exec("VACUUM INTO '"+backup.replaceAll("'","''")+"'");chmodSync(backup,0o600);
    }
    transaction(()=>{
      db.exec(readFileSync(new URL('./migrations/'+file,import.meta.url),'utf8'));
      db.exec('PRAGMA user_version='+target);
    });
  }
  transaction(()=>{
    db.exec('CREATE TABLE IF NOT EXISTS lumina_extensions(name TEXT PRIMARY KEY,checksum TEXT NOT NULL) STRICT');
    for(const name of portalExtensions) {
      const sql=readFileSync(new URL('./extensions/'+name+'.sql',import.meta.url),'utf8');
      const checksum=createHash('sha256').update(sql).digest('hex');
      const prior=db.prepare('SELECT checksum FROM lumina_extensions WHERE name=?').get(name);
      if(prior && prior.checksum!==checksum)throw new Error('La migración de membresías cambió: '+name);
      if(!prior) {
        db.exec(sql);
        db.prepare('INSERT INTO lumina_extensions VALUES(?,?)').run(name,checksum);
      }
    }
  });
  return {
    iterate: (sql, ...values) => db.prepare(sql).iterate(...values),
    all: (sql, ...values) => db.prepare(sql).all(...values),
    get: (sql, ...values) => db.prepare(sql).get(...values),
    run: (sql, ...values) => db.prepare(sql).run(...values),
    transaction,
    readSnapshot: work => transaction(work, true),
    close: () => db.close(),
  };
}
