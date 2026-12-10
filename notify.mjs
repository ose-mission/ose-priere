// OSE. — envoi des notifications (lancé automatiquement par GitHub Actions toutes les 10 minutes).
// Envoie : un nouveau sujet (si « Envoyer une notification » était coché) et une prière marquée exaucée.
// Chaque personne ne reçoit que les sujets de son cercle. Les sujets « Équipe » restent anonymes à l'écran verrouillé.
import admin from 'firebase-admin';

const APP_URL = 'https://ose-mission.github.io/ose-priere/';
const WHO_SEES = {
  public: ['public', 'intercesseur', 'equipe'],
  intercesseurs: ['intercesseur', 'equipe'],
  equipe: ['equipe']
};
const DEAD_TOKEN = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument'
]);

if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  console.error('Secret FIREBASE_SERVICE_ACCOUNT manquant.');
  process.exit(1);
}
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = admin.firestore();
const fcm = admin.messaging();

const [newSnap, answeredSnap, newsSnap, progressSnap, msgSnap] = await Promise.all([
  db.collection('subjects').where('notifyPending', '==', true).get(),
  db.collection('subjects').where('answeredPending', '==', true).get(),
  db.collection('news').where('notifyPending', '==', true).get(),
  db.collection('subjects').where('progressPending', '==', true).get(),
  db.collection('messages').where('notifyPending', '==', true).get()
]);
if ([newSnap, answeredSnap, newsSnap, progressSnap, msgSnap].every((x) => x.empty)) {
  console.log('Rien à envoyer.');
  process.exit(0);
}

// Rôle de chaque membre, et appareils inscrits.
const roles = {};
(await db.collection('users').get()).forEach((d) => { roles[d.id] = d.data().role; });
const devices = []; // { uid, token, ref }
(await db.collectionGroup('tokens').get()).forEach((d) => {
  const uid = d.ref.parent.parent?.id;
  const token = d.data().token;
  if (uid && token) devices.push({ uid, token, ref: d.ref });
});

function message(subject, kind) {
  const confidential = subject.circle === 'equipe';
  if (kind === 'new') {
    return {
      title: confidential ? 'Nouveau sujet (Équipe)' : 'Nouveau sujet de prière',
      body: confidential ? 'Un sujet confidentiel vient d’être partagé.' : subject.title
    };
  }
  if (kind === 'progress') {
    return {
      title: 'Des nouvelles d’un sujet que tu portes',
      body: confidential ? 'Un sujet de l’équipe a avancé.' : `Des avancées : ${subject.title}`
    };
  }
  if (kind === 'message') {
    return { title: 'Nouvel encouragement', body: `${subject.fromName || 'Quelqu’un'} vous a laissé un mot.` };
  }
  if (kind === 'news') {
    return {
      title: confidential ? 'Nouvelles de l’équipe (Équipe)' : 'Nouvelles d’OSE.',
      body: confidential ? 'De nouvelles infos ont été partagées dans le cercle Équipe.' : subject.title
    };
  }
  return {
    title: 'Prière exaucée',
    body: confidential ? 'Un sujet de l’équipe a été exaucé.' : subject.title
  };
}

async function send(subject, kind) {
  const allowed = kind === 'message' ? ['equipe'] : (WHO_SEES[subject.circle] || []);
  const praying = new Set(subject.prayedBy || []);
  const targets = devices.filter((d) => allowed.includes(roles[d.uid])
    && !((kind === 'new' || kind === 'news') && d.uid === subject.authorUid)
    && !(kind === 'progress' && !praying.has(d.uid)));
  const { title, body } = message(subject, kind);
  let ok = 0;
  for (let i = 0; i < targets.length; i += 500) {
    const batch = targets.slice(i, i + 500);
    const res = await fcm.sendEachForMulticast({
      tokens: batch.map((d) => d.token),
      notification: { title, body },
      webpush: {
        notification: { icon: APP_URL + 'icon-192.png' },
        fcmOptions: { link: APP_URL }
      }
    });
    ok += res.successCount;
    await Promise.all(res.responses.map(async (r, j) => {
      if (!r.success && DEAD_TOKEN.has(r.error?.code)) await batch[j].ref.delete().catch(() => {});
    }));
  }
  return { ok, total: targets.length };
}

for (const d of newSnap.docs) {
  const r = await send(d.data(), 'new');
  await d.ref.update({ notifyPending: false, notifiedAt: admin.firestore.FieldValue.serverTimestamp() });
  console.log(`Nouveau sujet ${d.id} : ${r.ok}/${r.total} appareils.`);
}
for (const d of answeredSnap.docs) {
  const r = await send(d.data(), 'answered');
  await d.ref.update({ answeredPending: false, answeredNotified: true });
  console.log(`Exaucé ${d.id} : ${r.ok}/${r.total} appareils.`);
}
for (const d of newsSnap.docs) {
  const r = await send(d.data(), 'news');
  await d.ref.update({ notifyPending: false, notifiedAt: admin.firestore.FieldValue.serverTimestamp() });
  console.log(`Nouvelle ${d.id} : ${r.ok}/${r.total} appareils.`);
}
for (const d of progressSnap.docs) {
  const r = await send(d.data(), 'progress');
  await d.ref.update({ progressPending: false });
  console.log(`Avancées ${d.id} : ${r.ok}/${r.total} appareils.`);
}
for (const d of msgSnap.docs) {
  const r = await send(d.data(), 'message');
  await d.ref.update({ notifyPending: false });
  console.log(`Encouragement ${d.id} : ${r.ok}/${r.total} appareils.`);
}
