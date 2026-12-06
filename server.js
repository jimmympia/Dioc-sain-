'use strict';
require('dotenv').config();
const express=require('express');
const helmet=require('helmet');
const rateLimit=require('express-rate-limit');
const bcrypt=require('bcryptjs');
const jwt=require('jsonwebtoken');
const {Pool}=require('pg');
const path=require('path');
const crypto=require('crypto');

const app=express(); app.set('trust proxy',1);
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:'2mb'}));
app.use('/api',(req,res,next)=>{res.setHeader('Cache-Control','no-store, no-cache, must-revalidate, private');res.setHeader('Pragma','no-cache');next()});
app.use(express.static(path.join(__dirname,'public')));
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_URL?.includes('localhost')?false:{rejectUnauthorized:false}});
const SECRET=process.env.JWT_SECRET;
if(!SECRET||SECRET.length<32) console.error('ATTENTION: JWT_SECRET doit contenir au moins 32 caractères.');
const loginLimiter=rateLimit({windowMs:15*60*1000,limit:8,keyGenerator:req=>norm(req.body?.name||'unknown'),standardHeaders:true,legacyHeaders:false,message:{error:'Trop de tentatives pour cet identifiant. Réessayez dans 15 minutes.'}});
const loginIpLimiter=rateLimit({
  windowMs:15*60*1000,
  limit:30,
  standardHeaders:true,
  legacyHeaders:false,
  message:{
    error:'Trop de tentatives depuis cette adresse. Réessayez dans 15 minutes.'
  }
});
const q=(s,p=[])=>pool.query(s,p);
const norm=s=>String(s||'').trim().toLocaleLowerCase('fr');
const fail=(res,status,msg)=>res.status(status).json({error:msg});
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);

const CLASS_SEED=[
['3ALL','3ème Allemand','BEPC','3èmes','Étude de texte:1|Correct. orthographe:1|Dictée:1|Expression écrite:1|Anglais:3|Allemand:2|Maths:4|PCT:3|SVT:2|Géo:2|ECM:2|EPS:2|Info:2|Dessin:1'],
['3ESP','3ème Espagnol','BEPC','3èmes','Étude de texte:1|Correct. orthographe:1|Dictée:1|Expression écrite:1|Anglais:3|Espagnol:2|Maths:4|PCT:3|SVT:2|Géo:2|ECM:2|EPS:2|Info:2|Dessin:1'],
['PAALL','Première A Allemand','Probatoire','Première A4','Littérature:3|Langue:2|Philo:3|Anglais:4|Allemand:3|Histoire:2|Géo:2|Maths:2|Info:2|EPS:2|Sciences:1|ECM:2|TM:1'],
['PAESP','Première A Espagnol','Probatoire','Première A4','Littérature:3|Langue:2|Philo:3|Anglais:4|Espagnol:3|Histoire:2|Géo:2|Maths:2|Sciences:1|TM:1|ECM:2|EPS:2|Info:2'],
['PC','Première C','Probatoire','Première C, D','Maths:6|Physique:4|Info:2|Chimie:2|SVT EEHB:2|Littérature:2|Langue:1|Philo:1|Anglais:3|Histoire:1|ECM:2|EPS:2|TM:1'],
['PD','Première D','Probatoire','Première C, D','Maths:4|Physique:2|SVT EEHB:6|Chimie:2|Littérature:2|Langue:1|Philo:1|Anglais:3|ECM:2|Histoire:1|TM:1|EPS:2|Info:2'],
['TAALL','Terminale A Allemand','Baccalauréat','Terminale A4','Littérature:3|Philo:4|Langue:2|Anglais:4|Allemand:3|Histoire:2|Géo:2|Maths:2|Sciences:1|Info théorique:2|ECM:2|EPS:2|Info pratique:1'],
['TAESP','Terminale A Espagnol','Baccalauréat','Terminale A4','Littérature:3|Langue:2|Philo:4|Anglais:4|Espagnol:3|Histoire:2|Géo:2|ECM:2|Maths:2|Info théorique:2|Sciences:1|EPS:2|Info pratique:1'],
['TD','Terminale D','Baccalauréat','Terminale C, D','Maths:4|Physique:2|SVT EEHB:4|Chimie théorique:1.5|Anglais:3|ECM:2|Philo:2|Géo:1|Littérature:2|Langue:1|Info théorique:2|EPS:2|SVT pratique:2|Chimie pratique:0.5|Info pratique:1'],
['TC','Terminale C','Baccalauréat','Terminale C, D','Maths:7|Physique théorique:3|Chimie théorique:1.5|Info théorique:2|Anglais:3|Géo:1|Littérature:2|Langue:1|Philo:2|SVT EEHB:2|ECM:2|EPS:2|Chimie pratique:0.5|Physique pratique:1|Info pratique:1']
];

async function migrate(){
 await q(`CREATE TABLE IF NOT EXISTS users(id BIGSERIAL PRIMARY KEY, full_name TEXT NOT NULL, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','teacher')), active BOOLEAN NOT NULL DEFAULT TRUE, session_version INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
 await q('ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0');
 await q(`CREATE TABLE IF NOT EXISTS exam_classes(id BIGSERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, exam_level TEXT NOT NULL, series TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`);
 await q(`CREATE TABLE IF NOT EXISTS subjects(id BIGSERIAL PRIMARY KEY, class_id BIGINT NOT NULL REFERENCES exam_classes(id) ON DELETE CASCADE, name TEXT NOT NULL, coefficient NUMERIC(6,2) NOT NULL CHECK(coefficient>0), active BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE(class_id,name))`);
 await q(`CREATE TABLE IF NOT EXISTS exams(id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, school_year TEXT, starts_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now(), active BOOLEAN DEFAULT TRUE)`);
 await q(`CREATE TABLE IF NOT EXISTS candidates(id BIGSERIAL PRIMARY KEY, class_id BIGINT NOT NULL REFERENCES exam_classes(id), full_name TEXT NOT NULL, gender TEXT CHECK(gender IN ('M','F')), identity_number TEXT, created_at TIMESTAMPTZ DEFAULT now())`);
 await q(`CREATE TABLE IF NOT EXISTS exam_candidates(id BIGSERIAL PRIMARY KEY, exam_id BIGINT NOT NULL REFERENCES exams(id) ON DELETE CASCADE, candidate_id BIGINT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE, table_number CHAR(4) NOT NULL, UNIQUE(exam_id,candidate_id), UNIQUE(exam_id,table_number))`);
 await q(`CREATE TABLE IF NOT EXISTS teacher_assignments(id BIGSERIAL PRIMARY KEY, teacher_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE, exam_id BIGINT NOT NULL REFERENCES exams(id) ON DELETE CASCADE, class_id BIGINT NOT NULL REFERENCES exam_classes(id) ON DELETE CASCADE, subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, UNIQUE(teacher_id,exam_id,class_id,subject_id))`);
 await q(`CREATE TABLE IF NOT EXISTS grade_deadlines(id BIGSERIAL PRIMARY KEY, exam_id BIGINT NOT NULL REFERENCES exams(id) ON DELETE CASCADE, class_id BIGINT NOT NULL REFERENCES exam_classes(id) ON DELETE CASCADE, subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, due_at TIMESTAMPTZ NOT NULL, UNIQUE(exam_id,class_id,subject_id))`);
 await q(`CREATE TABLE IF NOT EXISTS grades(id BIGSERIAL PRIMARY KEY, exam_id BIGINT NOT NULL REFERENCES exams(id) ON DELETE CASCADE, candidate_id BIGINT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE, subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, score NUMERIC(5,2) CHECK(score>=0 AND score<=20), status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted')), teacher_id BIGINT REFERENCES users(id), submitted_at TIMESTAMPTZ, updated_at TIMESTAMPTZ DEFAULT now(), UNIQUE(exam_id,candidate_id,subject_id))`);
 await q(`CREATE TABLE IF NOT EXISTS comments(id BIGSERIAL PRIMARY KEY, exam_id BIGINT REFERENCES exams(id) ON DELETE CASCADE, candidate_id BIGINT REFERENCES candidates(id) ON DELETE CASCADE, class_id BIGINT REFERENCES exam_classes(id) ON DELETE CASCADE, author_id BIGINT REFERENCES users(id), kind TEXT NOT NULL, body TEXT NOT NULL, visibility TEXT NOT NULL DEFAULT 'admin', created_at TIMESTAMPTZ DEFAULT now())`);
 await q(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT)`);
 await q(`CREATE TABLE IF NOT EXISTS notification_events(id BIGSERIAL PRIMARY KEY, event_key TEXT UNIQUE NOT NULL, body JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now(), read_at TIMESTAMPTZ)`);
 await q(`CREATE TABLE IF NOT EXISTS audit_logs(id BIGSERIAL PRIMARY KEY, actor_id BIGINT REFERENCES users(id), action TEXT NOT NULL, details JSONB, created_at TIMESTAMPTZ DEFAULT now())`);
 await q(`CREATE SEQUENCE IF NOT EXISTS teacher_code_seq START 1 INCREMENT 1 MINVALUE 1 MAXVALUE 999 NO CYCLE`);
  const duplicateNames=await q(`
   SELECT lower(full_name) AS name,COUNT(*)::int AS total
   FROM users
   GROUP BY lower(full_name)
   HAVING COUNT(*)>1
   LIMIT 5
 `);

 if(duplicateNames.rowCount){
   throw Error(
     'Migration interrompue : plusieurs comptes ont le même nom. '+
     'Aucune donnée n’a été supprimée. Vérifiez les doublons dans users.'
   );
 }
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS users_full_name_ci_unique ON users (lower(full_name))`);
  const duplicateAssignments=await q(`
   SELECT exam_id,class_id,subject_id,COUNT(*)::int AS total
   FROM teacher_assignments
   GROUP BY exam_id,class_id,subject_id
   HAVING COUNT(*)>1
   LIMIT 5
 `);

 if(duplicateAssignments.rowCount){
   throw Error(
     'Migration interrompue : plusieurs enseignants sont affectés '+
     'à la même matière, classe et session. Aucune donnée supprimée.'
   );
 }
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS teacher_assignment_one_owner ON teacher_assignments(exam_id,class_id,subject_id)`);
 for(const [code,name,level,series,subText] of CLASS_SEED){
  const cr=await q(
  `INSERT INTO exam_classes(code,name,exam_level,series)
   VALUES($1,$2,$3,$4)
   ON CONFLICT(code) DO NOTHING
   RETURNING id`,
  [code,name,level,series]
);

let classId=cr.rows[0]?.id;

if(!classId){
  const existing=await q(
    'SELECT id FROM exam_classes WHERE code=$1',
    [code]
  );

  if(!existing.rowCount){
    throw Error(`Classe introuvable après migration : ${code}`);
  }

  classId=existing.rows[0].id;
}

for(const item of subText.split('|')){
  const i=item.lastIndexOf(':');

  await q(
    `INSERT INTO subjects(class_id,name,coefficient)
     VALUES($1,$2,$3)
     ON CONFLICT(class_id,name) DO NOTHING`,
    [classId,item.slice(0,i),Number(item.slice(i+1))]
  );
}
 }
 if(process.env.ADMIN_NAME&&process.env.ADMIN_PASSWORD){const hash=await bcrypt.hash(process.env.ADMIN_PASSWORD,12);await q(`INSERT INTO users(full_name,username,password_hash,role) VALUES($1,'admin',$2,'admin') ON CONFLICT(username) DO NOTHING`,[process.env.ADMIN_NAME,hash]);}
}
async function auth(req,res,next){try{const h=req.headers.authorization||'';const token=h.startsWith('Bearer ')?h.slice(7):null;if(!token)return fail(res,401,'Connexion requise.'); req.user=jwt.verify(token,SECRET);
if(!Number.isSafeInteger(Number(req.user.id))||Number(req.user.id)<=0){
  return fail(res,401,'Identifiant de session invalide.');
}const u=await q('SELECT active,role,session_version FROM users WHERE id=$1',[req.user.id]);if(!u.rowCount||!u.rows[0].active)return fail(res,401,'Compte désactivé ou inexistant.');if(Number(req.user.sv)!==Number(u.rows[0].session_version))return fail(res,401,'Session révoquée. Reconnectez-vous.');req.user.role=u.rows[0].role;next()}catch(e){return fail(res,401,'Session invalide ou expirée.');}}
const admin=(req,res,next)=>req.user?.role==='admin'?next():fail(res,403,'Accès réservé à l’administrateur.');

const audit=async(user,action,details={},db=q)=>{
  return db(
    'INSERT INTO audit_logs(actor_id,action,details) VALUES($1,$2,$3)',
    [user?.id||null,action,details]
  );
};

const makeCode=async()=>{const r=await q("SELECT nextval('teacher_code_seq') AS n");const n=Number(r.rows[0].n);if(n>999)throw Error('Tous les codes disponibles sont utilisés.');return 'u24a'+String(n).padStart(3,'0')};

app.get('/api/health',asyncRoute(async(req,res)=>{await q('SELECT 1');res.json({ok:true,database:'connected',version:'1.0.0'})}));

app.post('/api/auth/login',loginIpLimiter,loginLimiter,asyncRoute(async(req,res)=>{
  const {name,code}=req.body||{};

  if(
    typeof name!=='string'||
    typeof code!=='string'||
    !name.trim()||
    !code
  ){
    return fail(res,400,'Nom et code requis.');
  }

  const r=await q(
    `SELECT *
     FROM users
     WHERE lower(full_name)=lower($1)
       AND active=true`,
    [name.trim()]
  );

  const u=r.rows[0];

  if(!u||!(await bcrypt.compare(code,u.password_hash))){
    return fail(res,401,'Identifiant ou code incorrect.');
  }

  const token=jwt.sign(
    {
      id:u.id,
      role:u.role,
      name:u.full_name,
      sv:u.session_version
    },
    SECRET,
    {expiresIn:'12h'}
  );

  await audit(u,'login');

  res.json({
    token,
    user:{
      id:u.id,
      name:u.full_name,
      role:u.role
    }
  });
}));

app.get('/api/me',auth,asyncRoute(async(req,res)=>{const r=await q('SELECT id,full_name,role,active FROM users WHERE id=$1',[req.user.id]);if(!r.rowCount||!r.rows[0].active)return fail(res,401,'Compte désactivé.');res.json({user:r.rows[0]})}));

// Public login link is the same permanent app URL. All management endpoints are admin-only.
app.get('/api/admin/overview',auth,admin,asyncRoute(async(req,res)=>{
 const [teachers,exams,classes,notifications,deadlines]=await Promise.all([
 q("SELECT id,full_name,username,active,created_at FROM users WHERE role='teacher' ORDER BY full_name"),q('SELECT * FROM exams ORDER BY created_at DESC'),q('SELECT * FROM exam_classes ORDER BY name'),q('SELECT * FROM notification_events ORDER BY created_at DESC LIMIT 30'),q(`SELECT d.*,e.name exam_name,c.name class_name,s.name subject_name FROM grade_deadlines d JOIN exams e ON e.id=d.exam_id JOIN exam_classes c ON c.id=d.class_id JOIN subjects s ON s.id=d.subject_id ORDER BY due_at`)
 ]);res.json({teachers:teachers.rows,exams:exams.rows,classes:classes.rows,notifications:notifications.rows,deadlines:deadlines.rows})}));


app.post('/api/admin/teachers',auth,admin,asyncRoute(async(req,res)=>{
  const full=String(req.body.fullName||'').trim();
  const code=String(req.body.code||'').trim();

  if(full.length<3||full.length>150){
    return fail(res,400,'Le nom complet doit contenir entre 3 et 150 caractères.');
  }

  if(!/^u\d{2}a\d{3}$/.test(code)){
    return fail(res,400,'Le code doit respecter le format u24a001.');
  }

  const existing=await q(
    `SELECT password_hash
     FROM users
     WHERE role='teacher'`,
    []
  );

  for(const user of existing.rows){
    if(await bcrypt.compare(code,user.password_hash)){
      return fail(res,409,'Ce code personnel est déjà attribué à un autre enseignant.');
    }
  }

  const hash=await bcrypt.hash(code,12);
  const username='teacher_'+crypto.randomBytes(6).toString('hex');

  let r;

  try{
    r=await q(
      `INSERT INTO users(
        full_name,username,password_hash,role
      )
      VALUES($1,$2,$3,'teacher')
      RETURNING id,full_name,username,active`,
      [full,username,hash]
    );
  }catch(e){
    if(e.code==='23505'){
      return fail(res,409,'Un compte portant déjà ce nom existe.');
    }
    throw e;
  }

  await audit(req.user,'teacher_created',{
    teacherId:r.rows[0].id
  });

  res.status(201).json({
    teacher:r.rows[0],
    temporaryCode:code
  });
}));



app.post('/api/admin/teachers/:id/reset-code',auth,admin,asyncRoute(async(req,res)=>{
  const code=String(req.body.code||'').trim();

  if(!/^u\d{2}a\d{3}$/.test(code)){
    return fail(res,400,'Le code doit respecter le format u24a001.');
  }

  const existing=await q(
    `SELECT id,password_hash
     FROM users
     WHERE role='teacher' AND id<>$1`,
    [req.params.id]
  );

  for(const user of existing.rows){
    if(await bcrypt.compare(code,user.password_hash)){
      return fail(res,409,'Ce code personnel est déjà attribué à un autre enseignant.');
    }
  }

  const hash=await bcrypt.hash(code,12);

  const r=await q(
    `UPDATE users
     SET password_hash=$1,
         session_version=session_version+1
     WHERE id=$2 AND role='teacher'
     RETURNING id,full_name`,
    [hash,req.params.id]
  );

  if(!r.rowCount){
    return fail(res,404,'Enseignant introuvable.');
  }

  await audit(req.user,'teacher_code_reset',{
    teacherId:req.params.id
  });

  res.json({
    teacher:r.rows[0],
    temporaryCode:code
  });
}));

app.patch('/api/admin/teachers/:id',auth,admin,asyncRoute(async(req,res)=>{const {active,fullName}=req.body;const r=await q("UPDATE users SET active=COALESCE($1,active),full_name=COALESCE($2,full_name) WHERE id=$3 AND role='teacher' RETURNING id,full_name,active",[active??null,fullName?.trim()||null,req.params.id]);if(!r.rowCount)return fail(res,404,'Enseignant introuvable.');await audit(req.user,'teacher_updated',{teacherId:req.params.id,active});res.json(r.rows[0])}));
app.delete('/api/admin/teachers/:id',auth,admin,asyncRoute(async(req,res)=>{
  const r=await q(
    `UPDATE users
     SET active=false,
         session_version=session_version+1
     WHERE id=$1 AND role='teacher'
     RETURNING id`,
    [req.params.id]
  );

  if(!r.rowCount)return fail(res,404,'Enseignant introuvable.');

  await audit(req.user,'teacher_archived',{
    teacherId:req.params.id
  });

  res.json({archived:true});
}));
app.get('/api/admin/subjects/:classId',auth,admin,asyncRoute(async(req,res)=>{const r=await q('SELECT * FROM subjects WHERE class_id=$1 ORDER BY name',[req.params.classId]);res.json(r.rows)}));
app.post('/api/admin/subjects',auth,admin,asyncRoute(async(req,res)=>{const {classId,name,coefficient}=req.body;if(!name||!Number.isFinite(Number(coefficient))||Number(coefficient)<=0)return fail(res,400,'Matière et coefficient positif requis.');const r=await q('INSERT INTO subjects(class_id,name,coefficient) VALUES($1,$2,$3) RETURNING *',[classId,String(name).trim(),coefficient]);await audit(req.user,'subject_created',r.rows[0]);res.status(201).json(r.rows[0])}));
app.patch('/api/admin/subjects/:id',auth,admin,asyncRoute(async(req,res)=>{const {name,coefficient,active}=req.body;const r=await q('UPDATE subjects SET name=COALESCE($1,name),coefficient=COALESCE($2,coefficient),active=COALESCE($3,active) WHERE id=$4 RETURNING *',[name?.trim()||null,coefficient??null,active??null,req.params.id]);if(!r.rowCount)return fail(res,404,'Matière introuvable.');await audit(req.user,'subject_updated',r.rows[0]);res.json(r.rows[0])}));
app.delete('/api/admin/subjects/:id',auth,admin,asyncRoute(async(req,res)=>{const used=await q('SELECT (EXISTS(SELECT 1 FROM grades WHERE subject_id=$1) OR EXISTS(SELECT 1 FROM teacher_assignments WHERE subject_id=$1) OR EXISTS(SELECT 1 FROM grade_deadlines WHERE subject_id=$1)) used',[req.params.id]);if(used.rows[0]?.used)return fail(res,409,'Cette matière est déjà utilisée dans des notes, attributions ou échéances. Désactivez-la pour préserver l’historique.');const r=await q('DELETE FROM subjects WHERE id=$1 RETURNING id',[req.params.id]);if(!r.rowCount)return fail(res,404,'Matière introuvable.');await audit(req.user,'subject_deleted',{subjectId:req.params.id});res.json({deleted:true})}));
app.post('/api/admin/exams',auth,admin,asyncRoute(async(req,res)=>{const {name,schoolYear}=req.body;if(!name)return fail(res,400,'Nom de l’examen requis.');const r=await q('INSERT INTO exams(name,school_year) VALUES($1,$2) RETURNING *',[name,schoolYear||null]);await audit(req.user,'exam_created',r.rows[0]);res.status(201).json(r.rows[0])}));


app.post('/api/admin/candidates/import',auth,admin,asyncRoute(async(req,res)=>{
  const {examId,classId,candidates}=req.body;

  const exam=Number(examId);
  const cls=Number(classId);

  if(
    !Number.isSafeInteger(exam)||exam<=0||
    !Number.isSafeInteger(cls)||cls<=0||
    !Array.isArray(candidates)||!candidates.length
  ){
    return fail(res,400,'Examen, classe et liste de candidats requis ou invalides.');
  }

  if(candidates.some(c=>!c||typeof c!=='object'||Array.isArray(c))){
    return fail(res,400,'La liste contient un candidat invalide.');
  }

  const valid=await q(
    `SELECT e.id
     FROM exams e
     JOIN exam_classes c ON c.id=$2
     WHERE e.id=$1
     LIMIT 1`,
    [exam,cls]
  );

  if(!valid.rowCount){
    return fail(res,400,'Examen ou classe introuvable.');
  }

  const client=await pool.connect();
  let added=0;
  let skipped=0;

  try{
    await client.query('BEGIN');

    for(const c of candidates){
      const full=String(c.fullName||'').trim();
      if(!full)continue;

      const gender=['M','F'].includes(
        String(c.gender||'').trim().toUpperCase()
      )?String(c.gender).trim().toUpperCase():null;

      const identity=String(c.identityNumber||'').trim()||null;

      let candidateId=null;

      if(identity){
        const existing=await client.query(
          `SELECT id
           FROM candidates
           WHERE class_id=$1
             AND BTRIM(identity_number)=$2
           ORDER BY id
           FOR UPDATE`,
          [cls,identity]
        );

        if(existing.rowCount>1){
          throw Error(
            'Plusieurs dossiers portent le numéro officiel '+identity+
            '. Corrigez les doublons avant de continuer.'
          );
        }

        if(existing.rowCount===1){
          candidateId=existing.rows[0].id;
        }
      }

      if(candidateId){
        const enrolled=await client.query(
          `SELECT 1
           FROM exam_candidates
           WHERE exam_id=$1 AND candidate_id=$2`,
          [exam,candidateId]
        );

        if(enrolled.rowCount){
          skipped++;
          continue;
        }
      }else{
        const cr=await client.query(
          `INSERT INTO candidates(
            class_id,full_name,gender,identity_number
          )
          VALUES($1,$2,$3,$4)
          RETURNING id`,
          [cls,full,gender,identity]
        );

        candidateId=cr.rows[0].id;
      }

      let no=null;

      for(let tries=0;tries<100;tries++){
        const candidateNo=String(
          crypto.randomInt(0,10000)
        ).padStart(4,'0');

        const chk=await client.query(
          `SELECT 1
           FROM exam_candidates
           WHERE exam_id=$1 AND table_number=$2`,
          [exam,candidateNo]
        );

        if(!chk.rowCount){
          no=candidateNo;
          break;
        }
      }

      if(no===null){
        throw Error('Impossible de générer un numéro de table unique.');
      }

      await client.query(
        `INSERT INTO exam_candidates(
          exam_id,candidate_id,table_number
        )
        VALUES($1,$2,$3)`,
        [exam,candidateId,no]
      );

      added++;
    }

    if(added===0&&skipped===0){
      await client.query('ROLLBACK');
      return fail(res,400,'Aucun candidat valide à importer.');
    }

    await client.query('COMMIT');

  }catch(e){
    await client.query('ROLLBACK');
    throw e;
  }finally{
    client.release();
  }

  await audit(req.user,'candidates_imported',{
    examId:exam,
    classId:cls,
    added,
    skipped
  });

  res.status(201).json({added,skipped});
}));


app.get('/api/admin/candidates/:examId/:classId',auth,admin,asyncRoute(async(req,res)=>{const r=await q(`SELECT c.id,c.full_name,c.identity_number,c.gender,ec.table_number FROM exam_candidates ec JOIN candidates c ON c.id=ec.candidate_id WHERE ec.exam_id=$1 AND c.class_id=$2 ORDER BY c.full_name`,[req.params.examId,req.params.classId]);res.json(r.rows)}));


app.post('/api/admin/assignments',auth,admin,asyncRoute(async(req,res)=>{
  const {teacherId,examId,classId,subjectId}=req.body;
  const ids=[teacherId,examId,classId,subjectId].map(Number);

  if(!ids.every(id=>Number.isSafeInteger(id)&&id>0)){
    return fail(res,400,'Identifiants d’affectation invalides.');
  }

  const client=await pool.connect();

  try{
    await client.query('BEGIN');

    const valid=await client.query(
      `SELECT u.id,u.full_name
       FROM users u
       JOIN exams e ON e.id=$2
       JOIN exam_classes c ON c.id=$3
       JOIN subjects s ON s.id=$4 AND s.class_id=c.id
       WHERE u.id=$1
         AND u.role='teacher'
         AND u.active=true
         AND EXISTS(
           SELECT 1
           FROM exam_candidates ec
           JOIN candidates ca ON ca.id=ec.candidate_id
           WHERE ec.exam_id=e.id
             AND ca.class_id=c.id
         )
       LIMIT 1`,
      ids
    );

    if(!valid.rowCount){
      await client.query('ROLLBACK');
      return fail(res,400,
        'Enseignant, examen, classe ou matière invalide. Vérifiez que la classe possède au moins un candidat inscrit à cet examen.'
      );
    }

    const current=await client.query(
      `SELECT ta.id,ta.teacher_id,u.full_name
       FROM teacher_assignments ta
       JOIN users u ON u.id=ta.teacher_id
       WHERE ta.exam_id=$1
         AND ta.class_id=$2
         AND ta.subject_id=$3
       FOR UPDATE OF ta`,
      [ids[1],ids[2],ids[3]]
    );

    let assignment;
    let oldTeacherId=null;
    let oldTeacherName=null;
    let replaced=false;

    if(current.rowCount){
      oldTeacherId=Number(current.rows[0].teacher_id);
      oldTeacherName=current.rows[0].full_name;

      if(oldTeacherId===ids[0]){
        await client.query('COMMIT');
        return res.status(200).json({alreadyAssigned:true});
      }

      const updated=await client.query(
        `UPDATE teacher_assignments
         SET teacher_id=$1
         WHERE id=$2
         RETURNING *`,
        [ids[0],current.rows[0].id]
      );

      assignment=updated.rows[0];
      replaced=true;
    }else{
      const inserted=await client.query(
        `INSERT INTO teacher_assignments
         (teacher_id,exam_id,class_id,subject_id)
         VALUES($1,$2,$3,$4)
         RETURNING *`,
        ids
      );

      assignment=inserted.rows[0];
    }

    
    const transferred=await client.query(
      `UPDATE grades g
       SET teacher_id=$1
       FROM candidates ca
       WHERE g.candidate_id=ca.id
         AND g.exam_id=$2
         AND ca.class_id=$3
         AND g.subject_id=$4
         AND g.status='draft'`,
      [ids[0],ids[1],ids[2],ids[3]]
    );


    await audit(
      req.user,
      replaced?'teacher_assignment_replaced':'teacher_assignment_created',
      {
        examId:ids[1],
        classId:ids[2],
        subjectId:ids[3],
        previousTeacherId:oldTeacherId,
        previousTeacherName:oldTeacherName,
        newTeacherId:ids[0],
        newTeacherName:valid.rows[0].full_name,
        transferredDrafts:transferred.rowCount
      },
      client
    );

    await client.query('COMMIT');

    res.status(replaced?200:201).json({
      assignment,
      replaced,
      transferredDrafts:transferred.rowCount
    });

  }catch(error){
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  }finally{
    client.release();
  }
}));



app.post('/api/admin/deadlines',auth,admin,asyncRoute(async(req,res)=>{
  const {examId,classId,subjectId,dueAt}=req.body;

  const exam=Number(examId);
  const cls=Number(classId);
  const subject=Number(subjectId);
  const timestamp=Date.parse(dueAt);

  if(
    !Number.isInteger(exam)||exam<=0||
    !Number.isInteger(cls)||cls<=0||
    !Number.isInteger(subject)||subject<=0
  ){
    return fail(res,400,'Examen, classe ou matière invalide.');
  }

  if(!dueAt||!Number.isFinite(timestamp)){
    return fail(res,400,'Date limite invalide.');
  }

  const valid=await q(`
    SELECT e.id
    FROM exams e
    JOIN exam_classes c ON c.id=$2
JOIN subjects s
  ON s.id=$3
 AND s.class_id=c.id
WHERE e.id=$1
  AND EXISTS (
    SELECT 1
    FROM exam_candidates ec
    JOIN candidates ca ON ca.id=ec.candidate_id
    WHERE ec.exam_id=e.id
      AND ca.class_id=c.id
  )
LIMIT 1
  `,[exam,cls,subject]);

  if(!valid.rowCount){
    return fail(
      res,
      400,
      'Cet examen, cette classe ou cette matière est introuvable ou incohérent.'
    );
  }

  const r=await q(`
    INSERT INTO grade_deadlines(
      exam_id,class_id,subject_id,due_at
    )
    VALUES($1,$2,$3,$4)
    ON CONFLICT(exam_id,class_id,subject_id)
    DO UPDATE SET due_at=EXCLUDED.due_at
    RETURNING *
  `,[exam,cls,subject,new Date(timestamp).toISOString()]);

  await audit(req.user,'deadline_set',r.rows[0]);

  res.json(r.rows[0]);
}));
app.get('/api/admin/deadline-report/:examId',auth,admin,asyncRoute(async(req,res)=>{
  const r=await q(`
    SELECT
      u.id teacher_id,
      u.full_name teacher_name,
      c.id class_id,
      c.name class_name,
      s.id subject_id,
      s.name subject_name,
      d.due_at,

      COUNT(DISTINCT ec.id)::int AS expected,

      COUNT(DISTINCT ec.id) FILTER(
        WHERE g.status='submitted'
          AND g.score IS NOT NULL
      )::int AS submitted,

      COUNT(DISTINCT ec.id) FILTER(
        WHERE g.score IS NOT NULL
      )::int AS entered,

      CASE
        WHEN COUNT(DISTINCT ec.id)=0
          THEN 'AUCUN CANDIDAT'

        WHEN COUNT(DISTINCT ec.id) FILTER(
          WHERE g.status='submitted'
            AND g.score IS NOT NULL
        )=COUNT(DISTINCT ec.id)
          THEN 'SOUMIS'

        WHEN COUNT(DISTINCT ec.id) FILTER(
          WHERE g.status='submitted'
            AND g.score IS NOT NULL
        )>0
          THEN 'PARTIELLEMENT SOUMIS'

        WHEN COUNT(DISTINCT ec.id) FILTER(
          WHERE g.score IS NOT NULL
        )=COUNT(DISTINCT ec.id)
          THEN 'À SOUMETTRE'

        WHEN COUNT(DISTINCT ec.id) FILTER(
          WHERE g.score IS NOT NULL
        )=0
          THEN 'NON COMMENCÉ'

        ELSE 'SAISIE PARTIELLE'
      END AS status

    FROM teacher_assignments a
    JOIN users u ON u.id=a.teacher_id
    JOIN exam_classes c ON c.id=a.class_id
    JOIN subjects s
  ON s.id=a.subject_id
 AND s.class_id=a.class_id

    LEFT JOIN grade_deadlines d
      ON d.exam_id=a.exam_id
     AND d.class_id=a.class_id
     AND d.subject_id=a.subject_id

    LEFT JOIN exam_candidates ec
      ON ec.exam_id=a.exam_id
     AND (
       SELECT class_id
       FROM candidates
       WHERE id=ec.candidate_id
     )=a.class_id

    LEFT JOIN grades g
  ON g.exam_id=a.exam_id
 AND g.candidate_id=ec.candidate_id
 AND g.subject_id=a.subject_id

    WHERE a.exam_id=$1

    GROUP BY
      u.id,u.full_name,
      c.id,c.name,
      s.id,s.name,
      d.due_at

    ORDER BY u.full_name,c.name,s.name
  `,[req.params.examId]);

  res.json(r.rows);
}));
app.post('/api/admin/grades/:id/edit',auth,admin,asyncRoute(async(req,res)=>{
  const rawScore=String(req.body?.score??'').trim().replace(',','.');
  const score=Number(rawScore);
  const gradeId=Number(req.params.id);

  if(!Number.isSafeInteger(gradeId)||gradeId<=0){
    return fail(res,400,'Identifiant de note invalide.');
  }

  if(rawScore===''||!Number.isFinite(score)||score<0||score>20){
    return fail(res,400,'La note doit être comprise entre 0 et 20.');
  }

  const client=await pool.connect();

  try{
    await client.query('BEGIN');

    const old=await client.query(
      `SELECT
         g.id,g.exam_id,g.candidate_id,g.subject_id,
         g.score,g.status,c.class_id
       FROM grades g
       JOIN candidates c ON c.id=g.candidate_id
       WHERE g.id=$1`,
      [gradeId]
    );

    if(!old.rowCount){
      await client.query('ROLLBACK');
      return fail(res,404,'Note introuvable.');
    }

    const initial=old.rows[0];

    // Verrouiller l'échéance avant la note, comme dans les routes enseignant.
    const deadline=await client.query(
      `SELECT due_at,clock_timestamp()>due_at AS expired
       FROM grade_deadlines
       WHERE exam_id=$1 AND class_id=$2 AND subject_id=$3
       FOR SHARE`,
      [initial.exam_id,initial.class_id,initial.subject_id]
    );

    if(deadline.rowCount&&deadline.rows[0].expired){
      await client.query('ROLLBACK');
      return fail(res,409,
        'L’échéance est dépassée. Toute modification de note est interdite.'
      );
    }

    const locked=await client.query(
      `SELECT
         g.id,g.exam_id,g.candidate_id,g.subject_id,
         g.score,g.status,c.class_id
       FROM grades g
       JOIN candidates c ON c.id=g.candidate_id
       WHERE g.id=$1
       FOR UPDATE OF g`,
      [gradeId]
    );

    if(!locked.rowCount){
      await client.query('ROLLBACK');
      return fail(res,404,'Note introuvable.');
    }

    const previous=locked.rows[0];

    if(previous.score!==null&&Number(previous.score)===score){
      await client.query('ROLLBACK');
      return res.json(previous);
    }

    const result=await client.query(
      `UPDATE grades
       SET score=$1,updated_at=clock_timestamp()
       WHERE id=$2
       RETURNING *`,
      [score,gradeId]
    );

    const updated=result.rows[0];

    // Vérification finale : une correction qui franchit l'échéance
    // pendant la transaction est annulée.
    const finalDeadline=await client.query(
      `SELECT clock_timestamp()>due_at AS expired
       FROM grade_deadlines
       WHERE exam_id=$1 AND class_id=$2 AND subject_id=$3`,
      [previous.exam_id,previous.class_id,previous.subject_id]
    );

    if(finalDeadline.rowCount&&finalDeadline.rows[0].expired){
      await client.query('ROLLBACK');
      return fail(res,409,
        'L’échéance vient d’être dépassée. La correction a été annulée.'
      );
    }

    await audit(req.user,'admin_grade_edit',{
      gradeId:previous.id,
      examId:previous.exam_id,
      candidateId:previous.candidate_id,
      subjectId:previous.subject_id,
      oldScore:previous.score===null?null:Number(previous.score),
      newScore:Number(updated.score),
      oldStatus:previous.status,
      newStatus:updated.status,
      administratorId:req.user.id,
      editedAt:updated.updated_at
    },client.query.bind(client));

    await client.query('COMMIT');
    return res.json(updated);

  }catch(e){
    try{
      await client.query('ROLLBACK');
    }catch(rollbackError){
      console.error('Erreur annulation transaction:',rollbackError);
    }

    console.error('Erreur correction administrative:',e);
    return fail(res,500,'Impossible de corriger la note.');

  }finally{
    client.release();
  }
}));

app.post('/api/admin/comments',auth,admin,asyncRoute(async(req,res)=>{
  const {
    examId,
    candidateId,
    classId,
    body,
    visibility='admin',
    kind='remarque'
  }=req.body;

  if(typeof body!=='string'||!body.trim()){
    return fail(res,400,'Commentaire vide.');
  }

  if(body.trim().length>5000){
    return fail(res,400,'Commentaire trop long (maximum 5000 caractères).');
  }

  if(!['admin','teacher'].includes(visibility)){
    return fail(res,400,'Visibilité du commentaire invalide.');
  }

  if(!['remarque','incident','information','discipline'].includes(kind)){
    return fail(res,400,'Type de commentaire invalide.');
  }

  const validId=v=>
    v===undefined||v===null||v===''||
    (Number.isSafeInteger(Number(v))&&Number(v)>0);

  if(!validId(examId)||!validId(candidateId)||!validId(classId)){
    return fail(res,400,'Identifiant invalide.');
  }

  const r=await q(
    `INSERT INTO comments(
       exam_id,candidate_id,class_id,author_id,
       kind,body,visibility
     )
     VALUES($1,$2,$3,$4,$5,$6,$7)
     RETURNING *`,
    [
      examId||null,
      candidateId||null,
      classId||null,
      req.user.id,
      kind,
      body.trim(),
      visibility
    ]
  );

  res.status(201).json(r.rows[0]);
}));
app.post('/api/admin/logo',auth,admin,asyncRoute(async(req,res)=>{const {dataUrl}=req.body;if(!/^data:image\/(png|jpeg|webp);base64,/.test(dataUrl||''))return fail(res,400,'Image PNG, JPEG ou WebP requise.');if(dataUrl.length>2_000_000)return fail(res,413,'Logo trop volumineux (maximum environ 1,5 Mo).');await q(`INSERT INTO settings(key,value) VALUES('logo_data_url',$1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`,[dataUrl]);res.json({saved:true})}));
app.get('/api/logo',asyncRoute(async(req,res)=>{const r=await q("SELECT value FROM settings WHERE key='logo_data_url'");res.json({logo:r.rows[0]?.value||null})}));

app.get('/api/teacher/work',auth,asyncRoute(async(req,res)=>{if(req.user.role!=='teacher')return fail(res,403,'Espace enseignant uniquement.');const r=await q(`SELECT a.exam_id,e.name exam_name,a.class_id,c.name class_name,a.subject_id,s.name subject_name,s.coefficient,d.due_at FROM teacher_assignments a JOIN exams e ON e.id=a.exam_id JOIN exam_classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id AND s.class_id=a.class_id LEFT JOIN grade_deadlines d ON d.exam_id=a.exam_id AND d.class_id=a.class_id AND d.subject_id=a.subject_id WHERE a.teacher_id=$1 AND e.active=true ORDER BY e.created_at DESC,c.name,s.name`,[req.user.id]);res.json(r.rows)}));

app.get('/api/teacher/grades/:examId/:classId/:subjectId',auth,asyncRoute(async(req,res)=>{
  if(req.user.role!=='teacher'){
    return fail(res,403,'Espace enseignant uniquement.');
  }

  const {examId,classId,subjectId}=req.params;

  const a=await q(
    `SELECT ta.id
     FROM teacher_assignments ta
     JOIN subjects s
       ON s.id=ta.subject_id
      AND s.class_id=ta.class_id
     JOIN exams e
       ON e.id=ta.exam_id
     WHERE ta.teacher_id=$1
       AND ta.exam_id=$2
       AND ta.class_id=$3
       AND ta.subject_id=$4
     LIMIT 1`,
    [req.user.id,examId,classId,subjectId]
  );

  if(!a.rowCount){
    return fail(res,403,'Matière non attribuée.');
  }

  
  const r=await q(
    `SELECT
       ec.table_number,
       COALESCE(g.score::text,'') AS score,
       COALESCE(g.status,'draft') AS status
     FROM exam_candidates ec
     JOIN candidates c ON c.id=ec.candidate_id
     LEFT JOIN grades g
       ON g.exam_id=ec.exam_id
      AND g.candidate_id=c.id
      AND g.subject_id=$3
     WHERE ec.exam_id=$1
       AND c.class_id=$2
     ORDER BY ec.table_number`,
    [examId,classId,subjectId]
  );

  res.json(r.rows);
}));

app.put('/api/teacher/grades/:examId/:classId/:subjectId',auth,asyncRoute(async(req,res)=>{
  if(req.user.role!=='teacher'){
    return fail(res,403,'Espace enseignant uniquement.');
  }

  const examId=Number(req.params.examId);
  const classId=Number(req.params.classId);
  const subjectId=Number(req.params.subjectId);
  const grades=req.body?.grades;

  if(
    !Number.isSafeInteger(examId)||examId<=0||
    !Number.isSafeInteger(classId)||classId<=0||
    !Number.isSafeInteger(subjectId)||subjectId<=0
  ){
    return fail(res,400,'Identifiants invalides.');
  }

  if(!Array.isArray(grades)||grades.length===0||grades.length>5000){
    return fail(res,400,'Liste de notes invalide.');
  }

  const prepared=[];
  const seen=new Set();

  for(const item of grades){
    const tableNumber=String(item?.tableNumber??'').trim();

if(!/^\d{4}$/.test(tableNumber)){
  return fail(res,400,'Numéro de table invalide.');
}

if(seen.has(tableNumber)){
  return fail(res,400,'Un numéro de table est présent plusieurs fois.');
}

seen.add(tableNumber);
    const rawScore=String(item?.score??'').trim().replace(',','.');

    const score=rawScore===''?null:Number(rawScore);

    if(rawScore!==''&&(!Number.isFinite(score)||score<0||score>20)){
      return fail(res,400,`Note invalide pour le numéro de table ${tableNumber}.`);
    }

    prepared.push({tableNumber,score});
  }

  const client=await pool.connect();

  try{
    await client.query('BEGIN');

    const assignment=await client.query(
  `SELECT ta.id
   FROM teacher_assignments ta
   JOIN subjects s
     ON s.id=ta.subject_id
    AND s.class_id=ta.class_id
   JOIN exams e
     ON e.id=ta.exam_id
   WHERE ta.teacher_id=$1
     AND ta.exam_id=$2
     AND ta.class_id=$3
     AND ta.subject_id=$4
   FOR UPDATE OF ta`,
  [req.user.id,examId,classId,subjectId]
);

    if(!assignment.rowCount){
      await client.query('ROLLBACK');
      return fail(res,403,'Matière non attribuée.');
    }

    const deadline=await client.query(
      `SELECT due_at,clock_timestamp()>due_at AS expired
       FROM grade_deadlines
       WHERE exam_id=$1
         AND class_id=$2
         AND subject_id=$3
       FOR SHARE`,
      [examId,classId,subjectId]
    );

    if(deadline.rowCount&&deadline.rows[0].expired){
      await client.query('ROLLBACK');
      return fail(res,409,'L’échéance est dépassée. Aucune nouvelle saisie ou modification n’est autorisée.');
    }

    const candidates=await client.query(
      `SELECT ec.table_number,ec.candidate_id
       FROM exam_candidates ec
       JOIN candidates c ON c.id=ec.candidate_id
       WHERE ec.exam_id=$1
         AND c.class_id=$2
         AND ec.table_number=ANY($3::char(4)[])
       FOR UPDATE OF ec`,
      [examId,classId,prepared.map(x=>x.tableNumber)]
    );

    if(candidates.rowCount!==prepared.length){
      await client.query('ROLLBACK');
      return fail(res,400,'Un ou plusieurs numéros de table ne correspondent pas à cet examen et à cette classe.');
    }

    const candidateByTable=new Map(
      candidates.rows.map(r=>[String(r.table_number).trim(),r.candidate_id])
    );

    let saved=0;

    for(const item of prepared){
      const candidateId=candidateByTable.get(item.tableNumber);

      
      const result=await client.query(
        `INSERT INTO grades(
           exam_id,candidate_id,subject_id,score,status,teacher_id,updated_at
         )
         VALUES($1,$2,$3,$4,'draft',$5,clock_timestamp())
         ON CONFLICT(exam_id,candidate_id,subject_id)
         DO UPDATE SET
           score=EXCLUDED.score,
           teacher_id=EXCLUDED.teacher_id,
           updated_at=clock_timestamp()
         WHERE grades.status='draft'
           AND (
             grades.teacher_id IS NULL
             OR grades.teacher_id=EXCLUDED.teacher_id
           )
         RETURNING id`,
        [examId,candidateId,subjectId,item.score,req.user.id]
      );

      if(!result.rowCount){
        await client.query('ROLLBACK');
        return fail(res,409,`La note du numéro de table ${item.tableNumber} est déjà soumise ou appartient à une autre affectation.`);
      }

      saved++;
    }

        const finalDeadline=await client.query(
      `SELECT clock_timestamp()>due_at AS expired
       FROM grade_deadlines
       WHERE exam_id=$1
         AND class_id=$2
         AND subject_id=$3`,
      [examId,classId,subjectId]
    );

    if(finalDeadline.rowCount&&finalDeadline.rows[0].expired){
      await client.query('ROLLBACK');
      return fail(res,409,
        'L’échéance vient d’être dépassée. Les enregistrements ont été annulés.'
      );
    }
    await audit(
      req.user,
      'teacher_grades_saved',
      {examId,classId,subjectId,saved},
      client.query.bind(client)
    );

    await client.query('COMMIT');

    return res.json({saved});

  }catch(e){
    try{
      await client.query('ROLLBACK');
    }catch(rollbackError){
      console.error('Erreur annulation transaction:',rollbackError);
    }

    console.error('Erreur enregistrement des notes:',e);
    return fail(res,500,'Erreur lors de l’enregistrement des notes.');

  }finally{
    client.release();
  }
}));
app.post('/api/teacher/submit/:examId/:classId/:subjectId',auth,asyncRoute(async(req,res)=>{
  if(req.user.role!=='teacher')return fail(res,403,'Espace enseignant uniquement.');

  const {examId,classId,subjectId}=req.params;
  const client=await pool.connect();

  try{
    await client.query('BEGIN');

    const assignment=await client.query(
      `SELECT id FROM teacher_assignments
       WHERE teacher_id=$1 AND exam_id=$2 AND class_id=$3 AND subject_id=$4
       FOR UPDATE`,
      [req.user.id,examId,classId,subjectId]
    );

    if(!assignment.rowCount){
      await client.query('ROLLBACK');
      return fail(res,403,'Matière non attribuée.');
    }

  const deadline=await client.query(
  `SELECT
     due_at,
     clock_timestamp()>due_at AS expired
   FROM grade_deadlines
   WHERE exam_id=$1
     AND class_id=$2
     AND subject_id=$3
   FOR SHARE`,
  [examId,classId,subjectId]
);

const dueAt=deadline.rowCount?deadline.rows[0].due_at:null;
const afterDeadline=deadline.rowCount
  ?deadline.rows[0].expired
  :false;

    const expected=await client.query(
      `SELECT COUNT(*)::int AS total
       FROM exam_candidates ec
       JOIN candidates c ON c.id=ec.candidate_id
       WHERE ec.exam_id=$1 AND c.class_id=$2`,
      [examId,classId]
    );

    if(expected.rows[0].total===0){
      await client.query('ROLLBACK');
      return fail(res,409,'Aucun candidat inscrit dans cette classe pour cet examen.');
    }

    
    const missing=await client.query(
      `SELECT COUNT(*)::int AS total
       FROM exam_candidates ec
       JOIN candidates c ON c.id=ec.candidate_id
       LEFT JOIN grades g
         ON g.exam_id=ec.exam_id
        AND g.candidate_id=c.id
        AND g.subject_id=$3
       WHERE ec.exam_id=$1
         AND c.class_id=$2
         AND (
           g.id IS NULL
           OR g.score IS NULL
           OR (
             $4::boolean=true
             AND g.status<>'submitted'
             AND g.updated_at>$5::timestamptz
           )
         )`,
      [examId,classId,subjectId,afterDeadline,dueAt]
    );


    if(missing.rows[0].total>0){
      await client.query('ROLLBACK');

      if(afterDeadline){
        return fail(
          res,
          409,
          `${missing.rows[0].total} note(s) manquante(s) ou enregistrée(s) après l'échéance. La soumission est refusée.`
        );
      }

      return fail(
        res,
        409,
        `${missing.rows[0].total} note(s) manquante(s). Complétez la saisie avant de soumettre.`
      );
    }


    await client.query(
      `UPDATE grades
       SET status='submitted',
           submitted_at=now()
       WHERE exam_id=$1
         AND subject_id=$2
         AND candidate_id IN (
           SELECT ec.candidate_id
           FROM exam_candidates ec
           JOIN candidates c ON c.id=ec.candidate_id
           WHERE ec.exam_id=$1
             AND c.class_id=$3
         )
         AND status='draft'`,
      [examId,subjectId,classId]
    );


    await audit(
      req.user,
      'teacher_grades_submitted',
      {examId,classId,subjectId},
      client.query.bind(client)
    );

    await client.query('COMMIT');

    res.json({submitted:true});

  }catch(e){
    try{
      await client.query('ROLLBACK');
    }catch(rollbackError){
      console.error('Erreur annulation transaction:',rollbackError);
    }

    console.error('Erreur soumission des notes:',e);
    return fail(res,500,'Erreur lors de la soumission des notes.');

  }finally{
    client.release();
  }
}));


function round2(n){return Math.round((n+Number.EPSILON)*100)/100}
app.get('/api/admin/exam-summary/:examId',auth,admin,asyncRoute(async(req,res)=>{
 const classes=(await q('SELECT * FROM exam_classes ORDER BY exam_level,series,name')).rows;const perClass=[];
 for(const cl of classes){
  const subs=(await q('SELECT id,coefficient FROM subjects WHERE class_id=$1 AND active=true',[cl.id])).rows;
  if(!subs.length)continue;
  const cand=(await q(`SELECT c.id,ec.table_number FROM exam_candidates ec JOIN candidates c ON c.id=ec.candidate_id WHERE ec.exam_id=$1 AND c.class_id=$2`,[req.params.examId,cl.id])).rows;
  let classified=0,admitted=0,totalAvg=0;
  for(const c of cand){ const gr=(await q(
  `SELECT subject_id,score
   FROM grades
   WHERE exam_id=$1
     AND candidate_id=$2
     AND status='submitted'
     AND score IS NOT NULL`,
  [req.params.examId,c.id]
)).rows;const gm=new Map(gr.map(x=>[Number(x.subject_id),x.score===null?null:Number(x.score)]));if(subs.every(s=>gm.has(Number(s.id))&&gm.get(Number(s.id))!==null)){const sum= subs.reduce((a,s)=>a+(gm.get(Number(s.id))*Number(s.coefficient)),0); const totalCoefficient=subs.reduce((a,s)=>a+Number(s.coefficient),0);
if(totalCoefficient<=0)continue;
const avg=round2(sum/totalCoefficient);classified++;totalAvg+=avg;if(avg>=10)admitted++;}}
  perClass.push({classId:cl.id,className:cl.name,examLevel:cl.exam_level,series:cl.series,total:cand.length,classified,unclassified:cand.length-classified,admitted,average:classified?round2(totalAvg/classified):null});
 }
 const bySeries=new Map();for(const c of perClass){const k=c.examLevel+' · '+c.series;if(!bySeries.has(k))bySeries.set(k,{examLevel:c.examLevel,series:c.series,total:0,classified:0,unclassified:0,admitted:0,weightedSum:0});const x=bySeries.get(k);x.total+=c.total;x.classified+=c.classified;x.unclassified+=c.unclassified;x.admitted+=c.admitted;if(c.average!==null)x.weightedSum+=c.average*c.classified;}
 const series=[...bySeries.values()].map(x=>({...x,average:x.classified?round2(x.weightedSum/x.classified):null}));res.json({classes:perClass,series});
}));
app.get('/api/admin/results/:examId/:classId',auth,admin,asyncRoute(async(req,res)=>{
  const {examId,classId}=req.params;

  const subs=(await q(
    `SELECT id,name,coefficient
     FROM subjects
     WHERE class_id=$1 AND active=true
     ORDER BY name`,
    [classId]
  )).rows;

  const rows=(await q(
    `SELECT
       c.id,
       c.full_name,
       c.gender,
       c.identity_number,
       ec.table_number,
       s.id AS subject_id,
       g.score
     FROM exam_candidates ec
     JOIN candidates c ON c.id=ec.candidate_id
     CROSS JOIN subjects s
     LEFT JOIN grades g
       ON g.exam_id=ec.exam_id
      AND g.candidate_id=c.id
      AND g.subject_id=s.id
      AND g.status='submitted'
      AND g.score IS NOT NULL
     WHERE ec.exam_id=$1
       AND c.class_id=$2
       AND s.class_id=$2
       AND s.active=true
     ORDER BY c.full_name,s.name`,
    [examId,classId]
  )).rows;

  const map=new Map();

  for(const r of rows){
    if(!map.has(r.id)){
      map.set(r.id,{
        id:r.id,
        name:r.full_name,
        gender:r.gender,
        tableNumber:r.table_number,
        identityNumber:r.identity_number,
        grades:{}
      });
    }

    map.get(r.id).grades[r.subject_id]=
      r.score===null?null:Number(r.score);
  }

  const candidates=[...map.values()].map(c=>{
    const complete=subs.every(s=>
      c.grades[s.id]!==null&&
      c.grades[s.id]!==undefined
    );

    const totalCoefficient=subs.reduce(
      (a,s)=>a+Number(s.coefficient),0
    );

    const avg=complete&&totalCoefficient>0
      ?round2(
        subs.reduce(
          (a,s)=>a+c.grades[s.id]*Number(s.coefficient),0
        )/totalCoefficient
      )
      :null;

    return{
      ...c,
      average:avg,
      decision:avg===null
        ?'NON CLASSÉ'
        :avg>=10?'ADMIS(E)':'ÉCHOUÉ(E)',
      appreciation:avg===null
        ?'—'
        :avg>=16?'Très Bien'
        :avg>=14?'Bien'
        :avg>=12?'Assez Bien'
        :avg>=10?'Passable'
        :'Insuffisant',
      missingSubjects:subs
        .filter(s=>
          c.grades[s.id]===null||
          c.grades[s.id]===undefined
        )
        .map(s=>s.name)
    };
  });

  // Seuls les candidats ayant toutes les notes soumises
  // participent au classement général.
  const ranked=candidates
    .filter(c=>c.average!==null)
    .sort((a,b)=>b.average-a.average);

  let last=null;
  let rank=0;

  ranked.forEach((c,i)=>{
    if(c.average!==last)rank=i+1;
    c.rank=rank;
    last=c.average;
  });

  // Les moyennes par matière utilisent toutes les notes
  // soumises disponibles, même pour les non-classés.
  const subjectStats=subs.map(s=>{
    const values=candidates
      .map(c=>c.grades[s.id])
      .filter(n=>n!==null&&n!==undefined);

    return{
      id:s.id,
      name:s.name,
      coefficient:Number(s.coefficient),
      count:values.length,
      average:values.length
        ?round2(values.reduce((a,b)=>a+b,0)/values.length)
        :null,
      max:values.length?Math.max(...values):null,
      min:values.length?Math.min(...values):null
    };
  });

  const stats={
    total:candidates.length,
    classified:ranked.length,
    unclassified:candidates.length-ranked.length,
    admitted:ranked.filter(c=>c.average>=10).length,
    average:ranked.length
      ?round2(
        ranked.reduce((a,c)=>a+c.average,0)/ranked.length
      )
      :null,
    subjects:subjectStats
  };

  res.json({
    subjects:subs.map(s=>({
      ...s,
      coefficient:Number(s.coefficient)
    })),
    candidates,
    stats
  });
}));

// Automatic admin alerts: first alert exactly 48h before deadline, plus overdue reminders.
async function checkDeadlines(){
  try{
    const r=await q(`
      SELECT
        d.*,
        e.name AS exam_name,
        c.name AS class_name,
        s.name AS subject_name,

        COUNT(DISTINCT ec.id)::int AS expected,

        COUNT(DISTINCT ec.id) FILTER(
          WHERE g.status='submitted'
            AND g.score IS NOT NULL
        )::int AS submitted

      FROM grade_deadlines d

      JOIN exams e ON e.id=d.exam_id
      JOIN exam_classes c ON c.id=d.class_id
      JOIN subjects s
  ON s.id=d.subject_id
 AND s.class_id=d.class_id

      LEFT JOIN exam_candidates ec
        ON ec.exam_id=d.exam_id

      LEFT JOIN candidates ca
        ON ca.id=ec.candidate_id
       AND ca.class_id=d.class_id

      LEFT JOIN grades g
        ON g.exam_id=d.exam_id
       AND g.candidate_id=ec.candidate_id
       AND g.subject_id=d.subject_id

      WHERE ca.id IS NOT NULL OR ec.id IS NULL

      GROUP BY
        d.id,e.name,c.name,s.name
    `);

    for(const x of r.rows){

      if(x.expected===0||x.submitted>=x.expected)continue;

      const dueTime=new Date(x.due_at).getTime();

      if(!Number.isFinite(dueTime))continue;

      const now=Date.now();
      const diff=dueTime-now;

      let type=null;

      if(diff<=48*60*60*1000&&diff>0){
        type='48H';
      }else if(diff<=0){
        type='RETARD';
      }

      if(!type)continue;

      // La clé contient l'échéance exacte.
      // Une modification de date ou d'heure
      // permet donc de créer une nouvelle alerte.
      const dueKey=new Date(x.due_at).toISOString();

      let key;

      if(type==='48H'){
        key=`48H:${x.id}:${dueKey}`;
      }else{
        const daysLate=Math.floor((now-dueTime)/86400000);
        key=`RETARD:${x.id}:${dueKey}:${daysLate}`;
      }

      const body={
        type,
        exam:x.exam_name,
        class:x.class_name,
        subject:x.subject_name,
        dueAt:x.due_at,
        submitted:x.submitted,
        expected:x.expected
      };

      await q(
        `INSERT INTO notification_events(event_key,body)
         VALUES($1,$2)
         ON CONFLICT(event_key) DO NOTHING`,
        [key,body]
      );
    }

  }catch(e){
    console.error('deadline worker:',e.message);
  }
}

app.post('/api/admin/notifications/:id/read',auth,admin,asyncRoute(async(req,res)=>{
  const id=Number(req.params.id);

  if(!Number.isSafeInteger(id)||id<=0){
    return fail(res,400,'Identifiant de notification invalide.');
  }

  const r=await q(
    `UPDATE notification_events
     SET read_at=COALESCE(read_at,now())
     WHERE id=$1
     RETURNING id,read_at`,
    [id]
  );

  if(!r.rowCount){
    return fail(res,404,'Notification introuvable.');
  }

  res.json({read:true,notification:r.rows[0]});
}));


app.get('/api/admin/comments/:examId/:classId',auth,admin,asyncRoute(async(req,res)=>{
  const examId=Number(req.params.examId);
  const classId=Number(req.params.classId);

  if(!Number.isSafeInteger(examId)||examId<=0||
     !Number.isSafeInteger(classId)||classId<=0){
    return fail(res,400,'Identifiant d’examen ou de classe invalide.');
  }

  const r=await q(
    `SELECT
       cm.*,
       u.full_name author,
       c.full_name candidate
     FROM comments cm
     LEFT JOIN users u ON u.id=cm.author_id
     LEFT JOIN candidates c ON c.id=cm.candidate_id
     WHERE cm.exam_id=$1
       AND cm.class_id=$2
     ORDER BY cm.created_at DESC`,
    [examId,classId]
  );

  res.json(r.rows);
}));

app.use('/api',(req,res)=>{
  res.status(404).json({
    error:'Route API introuvable.',
    path:req.originalUrl
  });
});
app.use((req,res,next)=>{
  if(req.method==='GET'&&!req.path.startsWith('/api/')){
    return res.sendFile(
      path.join(__dirname,'public','index.html')
    );
  }

  next();
});
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:'Erreur interne du serveur.'})});

let deadlineWorkerRunning=false;

async function safeCheckDeadlines(){
  if(deadlineWorkerRunning)return;

  deadlineWorkerRunning=true;

  try{
    await checkDeadlines();
  }finally{
    deadlineWorkerRunning=false;
  }
} (async()=>{try{if(!process.env.DATABASE_URL)throw Error('DATABASE_URL absent');if(!SECRET||SECRET.length<32)throw Error('JWT_SECRET absent ou trop court');await migrate();await safeCheckDeadlines();setInterval(safeCheckDeadlines,5*60*1000).unref();app.listen(process.env.PORT||3000,()=>console.log('Serveur examens démarré'));}catch(e){console.error('Démarrage impossible:',e.message);process.exit(1)}})();
