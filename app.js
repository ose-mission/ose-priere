// OSE. — application de prière (semaine 1 : connexion, cercles, sujets, « J'ai prié », membres)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signOut, updateProfile
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where,
  onSnapshot, arrayUnion, arrayRemove, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {
  getMessaging, getToken, deleteToken, onMessage, isSupported
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js';
import { firebaseConfig, vapidKey } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- Rôles et cercles ----------
const ROLE_LABEL = { public: 'Abonné·e', intercesseur: 'Intercesseur', equipe: 'Équipe' };
const CIRCLE_LABEL = { public: 'Public', intercesseurs: 'Intercesseurs', equipe: 'Équipe' };
const VISIBLE = {
  public: ['public'],
  intercesseur: ['public', 'intercesseurs'],
  equipe: ['public', 'intercesseurs', 'equipe']
};

// ---------- État ----------
const state = {
  user: null,        // utilisateur Firebase
  profile: null,     // { name, email, role }
  subjects: [],      // sujets visibles
  members: [],       // équipe seulement
  news: [],          // nouvelles visibles
  welcome: null,     // espace de bienvenue (config/welcome)
  messages: [],      // encouragements reçus (équipe seulement)
  tab: 'accueil',
  filter: 'tous',
  unsub: []
};

// ---------- Petits outils DOM (le texte est toujours inséré en texte brut, jamais en HTML) ----------
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const $view = document.getElementById('view');
const $nav = document.getElementById('nav');
// Mise à jour en direct (données reçues) : garde la position de lecture et n'interrompt pas un formulaire.
function rerender() {
  if (state.inForm) return;
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}
function mount(...nodes) {
  $view.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false));
  window.scrollTo(0, 0);
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 2600);
}
const svg = (paths) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.9'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = paths; // chemins SVG fixes, écrits ici, jamais issus des données
  return s;
};
const ICON = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.6.8 2.7 2.6 3 5.2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.2-6 8-6s7 2 8 6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-2 2"/><path d="M8 9h5M8 13h5"/>'
};
const isEquipe = () => state.profile?.role === 'equipe';
const isEditor = () => isEquipe() && state.profile?.editor === true;
function frError(e) {
  const c = e?.code || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'E-mail ou mot de passe incorrect.';
  if (c.includes('email-already-in-use')) return 'Un compte existe déjà avec cet e-mail.';
  if (c.includes('weak-password')) return 'Le mot de passe doit faire au moins 6 caractères.';
  if (c.includes('invalid-email')) return 'Adresse e-mail invalide.';
  if (c.includes('permission-denied')) return "Tu n'as pas les droits pour cette action.";
  if (c.includes('network')) return 'Pas de connexion internet.';
  return 'Une erreur est survenue. Réessaie.';
}

// ---------- Écran de connexion ----------
// ---------- Notifications ----------
const TOKEN_KEY = 'ose-notif-token';
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let messaging = null;
async function getMessagingSafe() {
  if (messaging) return messaging;
  try { if (!(await isSupported())) return null; } catch { return null; }
  messaging = getMessaging(app);
  onMessage(messaging, (p) => toast(`${p.notification?.title || 'OSE.'} — ${p.notification?.body || ''}`));
  return messaging;
}
const tokenId = (t) => t.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 900);
function notifStatus() {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return (isIOS && !isStandalone()) ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission === 'granted' && localStorage.getItem(TOKEN_KEY)) return 'on';
  return 'off';
}
async function registerToken(m) {
  const reg = await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  const token = await getToken(m, { vapidKey, serviceWorkerRegistration: reg });
  if (!token) throw new Error('no-token');
  const old = localStorage.getItem(TOKEN_KEY);
  if (old && old !== token) { try { await deleteDoc(doc(db, 'users', state.user.uid, 'tokens', tokenId(old))); } catch {} }
  await setDoc(doc(db, 'users', state.user.uid, 'tokens', tokenId(token)), {
    token, createdAt: serverTimestamp(), device: navigator.userAgent.slice(0, 120)
  });
  localStorage.setItem(TOKEN_KEY, token);
}
async function enableNotifications() {
  if (!vapidKey || vapidKey.startsWith('A_REMPLIR')) { toast('Les notifications ne sont pas encore configurées.'); return; }
  const m = await getMessagingSafe();
  if (!m) { toast('Cet appareil ne permet pas les notifications.'); return; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Notifications refusées.'); render(); return; }
  try { await registerToken(m); toast('Notifications activées.'); }
  catch (e) { console.error(e); toast("Impossible d'activer les notifications. Réessaie."); }
  render();
}
async function disableNotifications() {
  const token = localStorage.getItem(TOKEN_KEY);
  try {
    if (token && state.user) await deleteDoc(doc(db, 'users', state.user.uid, 'tokens', tokenId(token)));
    const m = await getMessagingSafe(); if (m) await deleteToken(m);
  } catch (e) { console.error(e); }
  localStorage.removeItem(TOKEN_KEY);
}
// Les jetons changent parfois : on le rafraîchit sans rien demander quand les notifications sont déjà actives.
async function syncToken() {
  if (notifStatus() !== 'on') return;
  try { const m = await getMessagingSafe(); if (m) await registerToken(m); } catch (e) { console.error(e); }
}
async function logout() {
  await disableNotifications();
  await signOut(auth);
}
function notifCard(full = false) {
  const st = notifStatus();
  if (st === 'install') return h('div', { class: 'notice' }, h('strong', {}, 'Notifications : '),
    'sur iPhone, installe d’abord l’appli (Safari › Partager › « Sur l’écran d’accueil »), puis ouvre-la depuis son icône pour les activer.');
  if (st === 'unsupported') return full ? h('p', { class: 'small muted' }, 'Ce navigateur ne permet pas les notifications.') : null;
  if (st === 'denied') return h('div', { class: 'notice' }, h('strong', {}, 'Notifications bloquées. '),
    'Autorise-les pour OSE. dans les réglages du téléphone (Réglages › Notifications), puis rouvre l’appli.');
  if (st === 'on') return full ? h('div', { class: 'card' },
    h('strong', {}, 'Notifications activées'),
    h('span', { class: 'small muted' }, 'Tu es prévenu·e des nouveaux sujets et des prières exaucées.'),
    h('button', { class: 'btn', onclick: async () => { await disableNotifications(); toast('Notifications désactivées.'); render(); } }, 'Désactiver sur cet appareil')) : null;
  return h('div', { class: 'card' },
    h('strong', {}, 'Ne manque aucun sujet'),
    h('span', { class: 'small muted' }, 'Reçois une notification quand l’équipe partage un nouveau sujet ou une prière exaucée.'),
    h('button', { class: 'btn primary', onclick: enableNotifications }, 'Activer les notifications'));
}

function brand() {
  return h('div', { class: 'brand' },
    h('img', { src: 'logo.jpg', alt: 'Symbole OSE.' }),
    h('div', {},
      h('div', { class: 'name' }, 'OSE', h('span', { class: 'dot' }, '.')),
      h('div', { class: 'tagline' }, 'OBÉIR. SEMER. ESPÉRER.')));
}

function viewAuth(mode = 'login') {
  $nav.hidden = true;
  const err = h('p', { class: 'error', role: 'alert' });
  const name = h('input', { type: 'text', name: 'name', autocomplete: 'name', required: true, maxlength: '60' });
  const email = h('input', { type: 'email', name: 'email', autocomplete: 'email', required: true });
  const pass = h('input', { type: 'password', name: 'password', autocomplete: mode === 'signup' ? 'new-password' : 'current-password', required: true, minlength: '6' });
  const submit = h('button', { class: 'btn primary block', type: 'submit' }, mode === 'signup' ? 'Créer mon compte' : 'Se connecter');

  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; submit.disabled = true;
      try {
        if (mode === 'signup') {
          state.signingUp = true;
          const cred = await createUserWithEmailAndPassword(auth, email.value.trim(), pass.value);
          await updateProfile(cred.user, { displayName: name.value.trim() });
          await setDoc(doc(db, 'users', cred.user.uid), {
            name: name.value.trim(), email: email.value.trim(), role: 'public', createdAt: serverTimestamp()
          });
          state.signingUp = false;
          state.user = cred.user;
          await loadProfile(cred.user);
        } else {
          await signInWithEmailAndPassword(auth, email.value.trim(), pass.value);
        }
      } catch (e2) { state.signingUp = false; err.textContent = frError(e2); submit.disabled = false; }
    }
  },
    mode === 'signup' ? h('label', {}, 'Prénom et nom', name) : null,
    h('label', {}, 'E-mail', email),
    h('label', {}, 'Mot de passe', pass),
    err, submit);

  const reset = h('button', {
    class: 'btn link', type: 'button',
    onclick: async () => {
      if (!email.value.trim()) { err.textContent = "Écris d'abord ton e-mail ci-dessus."; return; }
      try { await sendPasswordResetEmail(auth, email.value.trim()); toast('E-mail de réinitialisation envoyé.'); }
      catch (e2) { err.textContent = frError(e2); }
    }
  }, 'Mot de passe oublié ?');

  mount(
    brand(),
    h('p', { class: 'muted' }, 'Une équipe. Un même appel.'),
    h('h1', {}, mode === 'signup' ? 'Créer un compte' : 'Connexion'),
    form,
    mode === 'login' ? reset : null,
    h('p', { class: 'small muted' },
      mode === 'signup' ? 'Déjà un compte ? ' : 'Pas encore de compte ? ',
      h('button', { class: 'btn link', type: 'button', onclick: () => viewAuth(mode === 'signup' ? 'login' : 'signup') },
        mode === 'signup' ? 'Se connecter' : "S'inscrire")),
    installHint()
  );
}

// ---------- Aide à l'installation ----------
function installHint() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return null;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return h('div', { class: 'notice' },
    h('strong', {}, "Installer l'appli : "),
    ios ? 'dans Safari, touche le bouton Partager puis « Sur l’écran d’accueil ».'
        : 'dans le menu du navigateur, choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».');
}

// ---------- Données ----------
async function loadProfile(user) {
  const snap = await getDoc(doc(db, 'users', user.uid));
  if (!snap.exists()) {
    // Compte créé mais profil manquant (inscription interrompue) : on le recrée au niveau public.
    const data = { name: user.displayName || user.email, email: user.email, role: 'public', createdAt: serverTimestamp() };
    await setDoc(doc(db, 'users', user.uid), data);
    state.profile = data;
  } else {
    state.profile = snap.data();
  }
  subscribe();
  render();
  syncToken();
}

function stopListeners() { state.unsub.forEach((u) => u()); state.unsub = []; }

function subscribe() {
  stopListeners();
  const circles = VISIBLE[state.profile.role] || ['public'];
  const byCircle = {};
  // Une écoute par cercle : les règles de sécurité vérifient chaque requête.
  for (const c of circles) {
    const q = query(collection(db, 'subjects'), where('circle', '==', c));
    state.unsub.push(onSnapshot(q, (snap) => {
      byCircle[c] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      state.subjects = Object.values(byCircle).flat()
        .sort((a, b) => (b.createdAt?.toMillis?.() || Date.now()) - (a.createdAt?.toMillis?.() || Date.now()));
      if (['accueil', 'sujets'].includes(state.tab)) rerender();
    }, (e) => toast(frError(e))));
  }
  state.unsub.push(onSnapshot(doc(db, 'config', 'welcome'), (snap) => {
    state.welcome = snap.exists() ? { exists: true, ...snap.data() } : { exists: false };
    if (state.tab === 'accueil') rerender();
  }, () => { state.welcome = { exists: false }; }));
  if (isEquipe()) {
    state.unsub.push(onSnapshot(collection(db, 'messages'), (snap) => {
      state.messages = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || Date.now()) - (a.createdAt?.toMillis?.() || Date.now()));
      if (['accueil', 'encouragements'].includes(state.tab)) rerender();
    }, () => {}));
  }
  const newsByCircle = {};
  for (const c of circles) {
    const q = query(collection(db, 'news'), where('circle', '==', c));
    state.unsub.push(onSnapshot(q, (snap) => {
      newsByCircle[c] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      state.news = Object.values(newsByCircle).flat()
        .sort((a, b) => (b.createdAt?.toMillis?.() || Date.now()) - (a.createdAt?.toMillis?.() || Date.now()));
      if (['accueil', 'nouvelles'].includes(state.tab)) rerender();
    }, (e) => toast(frError(e))));
  }
  if (isEquipe()) {
    state.unsub.push(onSnapshot(collection(db, 'users'), (snap) => {
      state.members = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr'));
      const me = state.members.find((m) => m.id === state.user.uid);
      if (me) state.profile = { ...state.profile, ...me };
      if (['membres', 'nouvelles', 'accueil'].includes(state.tab)) rerender();
    }, (e) => toast(frError(e))));
  }
}

async function togglePrayer(s) {
  const uid = state.user.uid;
  const prayed = (s.prayedBy || []).includes(uid);
  try {
    await updateDoc(doc(db, 'subjects', s.id), { prayedBy: prayed ? arrayRemove(uid) : arrayUnion(uid) });
    if (!prayed) toast('Merci de porter ce sujet.');
  } catch (e) { toast(frError(e)); }
}

// ---------- Composants ----------
async function toggleIn(ref, field, list) {
  const uid = state.user.uid;
  const on = (list || []).includes(uid);
  try {
    await updateDoc(ref, { [field]: on ? arrayRemove(uid) : arrayUnion(uid) });
    if (!on) toast({ encouragedBy: 'Merci pour ton encouragement !', thanksBy: 'Merci Seigneur !', walkers: 'Merci de cheminer avec nous !' }[field] || 'Merci !');
    return !on;
  }
  catch (e) { toast(frError(e)); return on; }
}
function reactButton({ list, label, onLabel, onclick, icon = ICON.heart, dark = false }) {
  const on = (list || []).includes(state.user.uid);
  return h('button', { class: 'btn ' + (on ? (dark ? 'ghost-light' : 'dark') : (dark ? 'primary' : '')), 'aria-pressed': String(on), onclick },
    svg(on ? ICON.check : icon), on ? (onLabel || label) : label);
}
function prayButton(s, dark = false) {
  const prayed = (s.prayedBy || []).includes(state.user.uid);
  return h('button', { class: 'btn ' + (prayed ? (dark ? 'ghost-light' : 'dark') : (dark ? 'primary' : '')), 'aria-pressed': String(prayed), onclick: () => togglePrayer(s) },
    prayed ? svg(ICON.check) : null, prayed ? 'Je prie pour ce sujet' : 'Je prie pour ce sujet');
}
const STATUS_LABEL = { en_cours: 'En cours', avancees: 'Des avancées', exauce: 'Prière exaucée' };
async function changeStatus(s, status) {
  if (status === s.status) return;
  let update = s.update || '';
  if (status === 'avancees' || status === 'exauce') {
    const t = prompt(status === 'exauce' ? 'Partage en une phrase comment Dieu a répondu (facultatif) :' : 'Qu’est-ce qui a avancé ? (une phrase, facultatif)', '');
    if (t === null) { render(); return; }
    update = t.trim().slice(0, 500);
  }
  const data = { status, update };
  if (status === 'avancees') data.progressPending = true;
  if (status === 'exauce') data.answeredPending = !s.answeredNotified;
  try { await updateDoc(doc(db, 'subjects', s.id), data); toast(STATUS_LABEL[status]); }
  catch (e) { toast(frError(e)); }
}

function subjectCard(s) {
  const n = (s.prayedBy || []).length;
  const t = (s.thanksBy || []).length;
  const answered = s.status === 'exauce';
  const statusSel = isEquipe() ? h('select', {
    'aria-label': 'Statut du sujet', style: 'min-height: 40px; padding: 6px 10px; font-size: 14px',
    onchange: (e) => changeStatus(s, e.target.value)
  }, ['en_cours', 'avancees', 'exauce'].map((k) => h('option', { value: k, selected: (s.status || 'en_cours') === k }, STATUS_LABEL[k]))) : null;
  return h('article', { class: 'card' },
    h('div', { class: 'tags' },
      h('span', { class: 'tag' }, CIRCLE_LABEL[s.circle] || s.circle),
      s.status === 'avancees' ? h('span', { class: 'tag answered' }, 'Des avancées') : null,
      answered ? h('span', { class: 'tag answered' }, 'Prière exaucée') : null,
      s.circle === 'equipe' ? h('span', { class: 'tag private' }, 'Confidentiel') : null),
    h('h3', { class: 'title' }, s.title),
    s.detail ? h('p', { class: 'detail muted' }, s.detail) : null,
    s.update && s.status !== 'en_cours' ? h('p', { class: 'update' }, h('strong', {}, answered ? 'Dieu a répondu : ' : 'Où on en est : '), s.update) : null,
    h('div', { class: 'row' },
      h('span', { class: 'small muted' }, n === 0 ? 'Personne encore' : n === 1 ? '1 personne prie' : `${n} personnes prient`),
      answered ? null : prayButton(s)),
    answered ? h('div', { class: 'row' },
      h('span', { class: 'small muted' }, t ? `${t} merci${t > 1 ? 's' : ''}` : ''),
      reactButton({ list: s.thanksBy, label: 'Merci Seigneur !', onclick: () => toggleIn(doc(db, 'subjects', s.id), 'thanksBy', s.thanksBy) })) : null,
    isEquipe() ? h('div', { class: 'row' },
      h('button', { class: 'btn link', onclick: () => viewSubjectForm(s) }, 'Modifier'),
      statusSel) : null
  );
}

// ---------- Nouvelles ----------
const MAX_PHOTOS = 2;
const PHOTO_MAX_CHARS = 240000; // ~180 Ko par photo, pour rester gratuit (photo stockée avec la nouvelle)
function fmtDate(ts) {
  const d = ts?.toDate?.(); if (!d) return 'à l’instant';
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}
async function compressPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    let max = 1280, q = 0.72;
    for (let i = 0; i < 8; i++) {
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL('image/jpeg', q);
      if (out.length <= PHOTO_MAX_CHARS) return out;
      max = Math.round(max * 0.8); q = Math.max(0.5, q - 0.06);
    }
    throw new Error('too-big');
  } finally { URL.revokeObjectURL(url); }
}
const safeLink = (u) => /^https:\/\/[^\s]+$/i.test(u || '') ? u : '';

function newsCard(n, compact = false) {
  const link = safeLink(n.link);
  return h('article', { class: 'card' },
    h('div', { class: 'tags' },
      h('span', { class: 'tag' }, CIRCLE_LABEL[n.circle] || n.circle),
      n.circle === 'equipe' ? h('span', { class: 'tag private' }, 'Confidentiel') : null,
      h('span', { class: 'small muted' }, fmtDate(n.createdAt))),
    h('h3', { class: 'title' }, n.title),
    (n.photos || []).length ? h('div', { class: 'photos' },
      (n.photos || []).map((p) => h('img', { src: p, alt: '', loading: 'lazy' }))) : null,
    n.text ? h('p', { class: 'detail', style: compact ? 'display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden' : null }, n.text) : null,
    compact && n.text && n.text.length > 220 ? h('button', { class: 'btn link', style: 'align-self:flex-start', onclick: () => { state.tab = 'nouvelles'; render(); } }, 'Lire la suite') : null,
    link ? h('a', { class: 'btn', href: link, target: '_blank', rel: 'noopener noreferrer' }, n.linkLabel || 'Ouvrir le lien') : null,
    h('div', { class: 'row' },
      h('span', { class: 'small muted' }, (n.encouragedBy || []).length ? `${(n.encouragedBy || []).length} encouragement${(n.encouragedBy || []).length > 1 ? 's' : ''}` : ''),
      reactButton({ list: n.encouragedBy, label: 'Je vous encourage', onclick: () => toggleIn(doc(db, 'news', n.id), 'encouragedBy', n.encouragedBy) })),
    isEquipe() ? h('button', {
      class: 'btn primary', onclick: () => viewSubjectForm(null, { title: 'Pour : ' + n.title, circle: n.circle })
    }, 'Prier pour ça') : null,
    isEditor() && !compact ? h('div', { class: 'row' },
      h('button', { class: 'btn link', onclick: () => viewNewsForm(n) }, 'Modifier'),
      h('button', {
        class: 'btn link', onclick: async () => {
          if (!confirm('Supprimer définitivement cette nouvelle ?')) return;
          try { await deleteDoc(doc(db, 'news', n.id)); toast('Nouvelle supprimée.'); }
          catch (e) { toast(frError(e)); }
        }
      }, 'Supprimer')) : null
  );
}

function viewNouvelles() {
  mount(
    h('div', { class: 'row' },
      h('h1', {}, 'Nouvelles'),
      isEditor() ? h('button', { class: 'btn dark', onclick: () => viewNewsForm() }, '+ Publier') : null),
    state.news.length ? state.news.map((n) => newsCard(n)) : h('p', { class: 'muted' }, 'Pas encore de nouvelles.')
  );
}

function viewNewsForm(n = null) {
  state.inForm = true;
  let photos = [...(n?.photos || [])];
  const err = h('p', { class: 'error', role: 'alert' });
  const title = h('input', { type: 'text', required: true, maxlength: '140', value: n?.title || '' });
  const text = h('textarea', { maxlength: '5000', style: 'min-height: 180px' }); text.value = n?.text || '';
  const link = h('input', { type: 'url', inputmode: 'url', placeholder: 'https://…', maxlength: '500', value: n?.link || '' });
  const linkLabel = h('input', { type: 'text', maxlength: '40', placeholder: 'Lire la newsletter', value: n?.linkLabel || '' });
  const circle = h('select', {},
    ['public', 'intercesseurs', 'equipe'].map((c) => h('option', { value: c, selected: (n?.circle || 'public') === c }, CIRCLE_LABEL[c])));
  const notify = h('input', { type: 'checkbox', checked: true, style: 'min-height: 0; width: 22px; height: 22px' });
  const thumbs = h('div', { class: 'photos' });
  const fileInput = h('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
  const addPhoto = h('button', { class: 'btn', type: 'button', onclick: () => fileInput.click() }, '+ Ajouter une photo');
  const submit = h('button', { class: 'btn primary block', type: 'submit' }, n ? 'Enregistrer' : 'Publier la nouvelle');

  function drawThumbs() {
    thumbs.replaceChildren(...photos.map((p, i) => h('div', { class: 'thumb' },
      h('img', { src: p, alt: `Photo ${i + 1}` }),
      h('button', { type: 'button', class: 'btn', 'aria-label': `Retirer la photo ${i + 1}`, onclick: () => { photos.splice(i, 1); drawThumbs(); } }, 'Retirer'))));
    addPhoto.hidden = photos.length >= MAX_PHOTOS;
  }
  fileInput.addEventListener('change', async () => {
    const files = [...fileInput.files].slice(0, MAX_PHOTOS - photos.length);
    fileInput.value = '';
    addPhoto.disabled = true; addPhoto.textContent = 'Préparation…';
    for (const f of files) {
      try { photos.push(await compressPhoto(f)); }
      catch { toast('Cette photo n’a pas pu être ajoutée.'); }
    }
    addPhoto.disabled = false; addPhoto.textContent = '+ Ajouter une photo';
    drawThumbs();
  });
  drawThumbs();

  mount(
    h('button', { class: 'btn link', onclick: () => { state.tab = 'nouvelles'; render(); } }, '← Retour'),
    h('h1', {}, n ? 'Modifier la nouvelle' : 'Publier une nouvelle'),
    h('form', {
      onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        const l = link.value.trim();
        if (l && !safeLink(l)) { err.textContent = 'Le lien doit commencer par https://'; return; }
        submit.disabled = true;
        const data = {
          title: title.value.trim(), text: text.value.trim(), circle: circle.value,
          link: l, linkLabel: linkLabel.value.trim(), photos
        };
        try {
          if (n) await updateDoc(doc(db, 'news', n.id), data);
          else await addDoc(collection(db, 'news'), {
            ...data, author: state.profile.name || '', authorUid: state.user.uid,
            notifyPending: notify.checked, createdAt: serverTimestamp()
          });
          toast(n ? 'Nouvelle modifiée.' : 'Nouvelle publiée.');
          state.tab = 'nouvelles'; render();
        } catch (e2) {
          err.textContent = String(e2?.message || '').includes('exceeds the maximum')
            ? 'Les photos sont trop lourdes. Retire-en une.' : frError(e2);
          submit.disabled = false;
        }
      }
    },
      h('label', {}, 'Titre', title),
      h('label', {}, 'Texte', text),
      h('div', { class: 'card', style: 'gap: 12px' },
        h('strong', {}, `Photos (${MAX_PHOTOS} maximum)`), thumbs, addPhoto, fileInput),
      h('label', {}, 'Lien (newsletter, vidéo, article… facultatif)', link),
      h('label', {}, 'Texte du bouton (facultatif)', linkLabel),
      h('label', {}, 'Qui peut la voir ?', circle),
      n ? null : h('label', { style: 'flex-direction: row; align-items: center; gap: 10px; font-weight: 500' },
        notify, 'Envoyer une notification aux personnes concernées'),
      h('div', { class: 'notice' },
        h('strong', {}, 'Sécurité : '),
        'Nos enfants et nos ados sont missionnaires avec nous : on peut parler d’eux et prier pour eux. En Public : pas de gros plan sur leur visage, ni prénom ni lieu précis. Prénoms et détails : cercles Intercesseurs ou Équipe. Les lieux sensibles restent dans le cercle Équipe.'),
      err, submit)
  );
}

// ---------- Bienvenue ----------
const WELCOME_KEY = 'ose-welcome-folded';
const DEFAULT_WELCOME = {
  title: 'Et si nous avancions ensemble ?',
  text: 'Bienvenue dans l’aventure OSE. !\n\nObéir. Semer. Espérer.\n\nNous sommes une équipe de familles réunies autour d’un même appel de Dieu : aimer, servir et semer l’espérance, notamment à Madagascar. Nos enfants et nos ados vivent cette mission avec nous.\n\nNous croyons que cette aventure ne se vit pas seuls. Cet espace vous permet de cheminer avec nous, de suivre la mission, de partager nos joies et nos défis, et de nous porter dans la prière.\n\nQue vous soyez à nos côtés depuis le début ou que vous veniez de nous rejoindre, nous sommes heureux de vous accueillir.\n\nEnsemble, semons l’espérance !\nL’équipe OSE.',
  photo: ''
};
function welcomeCard() {
  const w = state.welcome?.exists ? state.welcome : { ...DEFAULT_WELCOME, walkers: [] };
  const folded = localStorage.getItem(WELCOME_KEY) === '1';
  if (folded) {
    return h('div', { class: 'card row', style: 'flex-direction: row' },
      h('span', {}, h('span', { class: 'eyebrow' }, 'Bienvenue'), ' ', h('strong', {}, w.title)),
      h('button', { class: 'btn link', onclick: () => { localStorage.removeItem(WELCOME_KEY); render(); } }, 'Relire'));
  }
  const walkers = w.walkers || [];
  return h('section', { class: 'card welcome', 'aria-label': 'Bienvenue' },
    h('span', { class: 'eyebrow' }, 'Bienvenue dans l’aventure'),
    h('h2', { class: 'title' }, w.title),
    w.photo ? h('div', { class: 'photos' }, h('img', { src: w.photo, alt: 'L’équipe OSE.' })) : null,
    h('p', { class: 'detail' }, w.text),
    state.welcome?.exists ? h('div', { class: 'row' },
      h('span', { class: 'small muted' }, walkers.length ? `${walkers.length} personne${walkers.length > 1 ? 's' : ''} chemine${walkers.length > 1 ? 'nt' : ''} avec nous` : ''),
      reactButton({ list: walkers, label: 'Je chemine avec vous', onclick: () => toggleIn(doc(db, 'config', 'welcome'), 'walkers', walkers) })) : null,
    h('div', { class: 'row' },
      h('button', { class: 'btn link', onclick: () => viewEncourageForm() }, 'Laisser un encouragement'),
      h('button', { class: 'btn link', onclick: () => { localStorage.setItem(WELCOME_KEY, '1'); render(); } }, 'Réduire')),
    isEditor() ? h('button', { class: 'btn', onclick: () => viewWelcomeForm() }, state.welcome?.exists ? 'Modifier l’accueil' : 'Personnaliser et activer l’accueil') : null
  );
}

function viewWelcomeForm() {
  state.inForm = true;
  const w = state.welcome?.exists ? state.welcome : DEFAULT_WELCOME;
  let photo = w.photo || '';
  const err = h('p', { class: 'error', role: 'alert' });
  const title = h('input', { type: 'text', required: true, maxlength: '140', value: w.title || '' });
  const text = h('textarea', { maxlength: '3000', style: 'min-height: 260px' }); text.value = w.text || '';
  const thumbs = h('div', { class: 'photos' });
  const fileInput = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
  const addPhoto = h('button', { class: 'btn', type: 'button', onclick: () => fileInput.click() }, 'Choisir la photo d’équipe');
  const submit = h('button', { class: 'btn primary block', type: 'submit' }, 'Enregistrer l’accueil');
  function draw() {
    thumbs.replaceChildren(...(photo ? [h('div', { class: 'thumb' }, h('img', { src: photo, alt: 'Photo d’équipe' }),
      h('button', { type: 'button', class: 'btn', onclick: () => { photo = ''; draw(); } }, 'Retirer'))] : []));
    addPhoto.textContent = photo ? 'Changer la photo' : 'Choisir la photo d’équipe';
  }
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0]; fileInput.value = ''; if (!f) return;
    addPhoto.disabled = true;
    try { photo = await compressPhoto(f); } catch { toast('Cette photo n’a pas pu être ajoutée.'); }
    addPhoto.disabled = false; draw();
  });
  draw();
  mount(
    h('button', { class: 'btn link', onclick: () => { state.tab = 'accueil'; render(); } }, '← Retour'),
    h('h1', {}, 'Espace de bienvenue'),
    h('p', { class: 'small muted' }, 'Ce message reste en haut de l’accueil pour tout le monde, y compris le cercle Public. Vérifiez bien chaque information.'),
    h('form', {
      onsubmit: async (e) => {
        e.preventDefault(); err.textContent = ''; submit.disabled = true;
        const data = { title: title.value.trim(), text: text.value.trim(), photo, updatedAt: serverTimestamp() };
        if (!state.welcome?.exists) data.walkers = [];
        try {
          await setDoc(doc(db, 'config', 'welcome'), data, { merge: true });
          localStorage.removeItem(WELCOME_KEY);
          toast('Accueil enregistré.'); state.tab = 'accueil'; render();
        } catch (e2) { err.textContent = frError(e2); submit.disabled = false; }
      }
    },
      h('label', {}, 'Titre', title),
      h('label', {}, 'Message', text),
      h('div', { class: 'card', style: 'gap: 12px' },
        h('strong', {}, 'Photo officielle'),
        h('span', { class: 'small muted' }, 'Adultes de l’équipe uniquement : ce message est public.'),
        thumbs, addPhoto, fileInput),
      err, submit)
  );
}

function viewEncourageForm() {
  state.inForm = true;
  const err = h('p', { class: 'error', role: 'alert' });
  const text = h('textarea', { required: true, maxlength: '1000', style: 'min-height: 160px' });
  const submit = h('button', { class: 'btn primary block', type: 'submit' }, 'Envoyer mon encouragement');
  mount(
    h('button', { class: 'btn link', onclick: () => { state.tab = 'accueil'; render(); } }, '← Retour'),
    h('h1', {}, 'Laisser un encouragement'),
    h('p', { class: 'muted' }, 'Un mot, un verset, une prière… Ton message est lu uniquement par l’équipe OSE.'),
    h('form', {
      onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        const t = text.value.trim(); if (!t) return;
        submit.disabled = true;
        try {
          await addDoc(collection(db, 'messages'), {
            text: t, fromUid: state.user.uid, fromName: state.profile.name || '', createdAt: serverTimestamp(), notifyPending: true
          });
          toast('Merci ! L’équipe a bien reçu ton message.'); state.tab = 'accueil'; render();
        } catch (e2) { err.textContent = frError(e2); submit.disabled = false; }
      }
    }, h('label', {}, 'Ton message', text), err, submit)
  );
}

function viewEncouragements() {
  mount(
    h('button', { class: 'btn link', onclick: () => { state.tab = 'accueil'; render(); } }, '← Retour'),
    h('h1', {}, 'Encouragements reçus'),
    h('p', { class: 'small muted' }, 'Visibles uniquement par l’équipe.'),
    state.messages.length ? state.messages.map((m) => h('article', { class: 'card' },
      h('div', { class: 'row' }, h('strong', {}, m.fromName || 'Anonyme'), h('span', { class: 'small muted' }, fmtDate(m.createdAt))),
      h('p', { class: 'detail' }, m.text),
      h('button', {
        class: 'btn link', style: 'align-self: flex-start', onclick: async () => {
          if (!confirm('Supprimer ce message ?')) return;
          try { await deleteDoc(doc(db, 'messages', m.id)); } catch (e) { toast(frError(e)); }
        }
      }, 'Supprimer'))) : h('p', { class: 'muted' }, 'Pas encore de message.')
  );
}

// ---------- Vues ----------
function viewAccueil() {
  const current = state.subjects.filter((s) => s.status !== 'exauce');
  const today = current[0];
  const answered = state.subjects.filter((s) => s.status === 'exauce' || s.status === 'avancees').slice(0, 2);
  const weekAgo = Date.now() - 7 * 864e5;
  const recentMsgs = state.messages.filter((m) => (m.createdAt?.toMillis?.() || Date.now()) > weekAgo).length;
  const first = (state.profile.name || '').split(' ')[0];

  mount(
    brand(),
    h('p', { class: 'muted' }, `Bonjour ${first}`),
    welcomeCard(),
    isEquipe() && state.messages.length ? h('button', { class: 'card', style: 'text-align: left; cursor: pointer', onclick: () => { state.tab = 'encouragements'; render(); } },
      h('strong', {}, `${state.messages.length} encouragement${state.messages.length > 1 ? 's' : ''} reçu${state.messages.length > 1 ? 's' : ''}`),
      h('span', { class: 'small muted' }, recentMsgs ? `dont ${recentMsgs} cette semaine · Lire` : 'Lire')) : null,
    state.news[0] ? h('div', { class: 'row' }, h('h2', {}, 'Dernière nouvelle'),
      h('button', { class: 'btn link', onclick: () => { state.tab = 'nouvelles'; render(); } }, 'Tout voir')) : null,
    state.news[0] ? newsCard(state.news[0], true) : null,
    h('div', { class: 'row' }, h('h2', {}, 'Prions ensemble'),
      h('button', { class: 'btn link', onclick: () => { state.tab = 'sujets'; render(); } }, 'Tout voir')),
    today
      ? h('section', { class: 'card dark', 'aria-label': 'Sujet du jour' },
          h('span', { class: 'eyebrow' }, today.status === 'avancees' ? 'Sujet du jour · Des avancées' : 'Sujet du jour'),
          h('h2', { class: 'title' }, today.title),
          today.detail ? h('p', { class: 'detail muted' }, today.detail) : null,
          h('div', { class: 'row' },
            h('span', { class: 'small muted' }, `${(today.prayedBy || []).length} prient`),
            prayButton(today, true)))
      : h('div', { class: 'card' }, h('p', { class: 'detail muted' }, 'Aucun sujet pour le moment.')),
    state.profile.role === 'public'
      ? h('div', { class: 'notice' }, 'Tu vois les sujets publics. Pour recevoir les sujets détaillés, demande à l’équipe de te passer intercesseur.')
      : null,
    notifCard(),
    answered.length ? h('h2', {}, 'Dieu à l’œuvre') : null,
    answered.map(subjectCard),
    installHint()
  );
}

function viewSujets() {
  const circles = VISIBLE[state.profile.role] || ['public'];
  const filters = ['tous', 'oeuvre', ...circles];
  const list = state.subjects.filter((s) => state.filter === 'tous'
    || (state.filter === 'oeuvre' ? (s.status === 'exauce' || s.status === 'avancees') : s.circle === state.filter));
  mount(
    h('div', { class: 'row' },
      h('h1', {}, 'Prions ensemble'),
      isEquipe() ? h('button', { class: 'btn dark', onclick: () => viewSubjectForm() }, '+ Ajouter') : null),
    h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrer les sujets' },
      filters.filter((f) => circles.length > 1 || f === 'tous' || f === 'oeuvre').map((f) => h('button', {
        class: 'chip', 'aria-pressed': String(state.filter === f),
        onclick: () => { state.filter = f; render(); }
      }, f === 'tous' ? 'Tous' : f === 'oeuvre' ? 'Dieu à l’œuvre' : CIRCLE_LABEL[f]))),
    list.length ? list.map(subjectCard) : h('p', { class: 'muted' }, 'Aucun sujet ici pour le moment.')
  );
}

function viewSubjectForm(s = null, prefill = {}) {
  state.inForm = true;
  const err = h('p', { class: 'error', role: 'alert' });
  const title = h('input', { type: 'text', required: true, maxlength: '140', value: s?.title || (prefill.title || '').slice(0, 140) });
  const detail = h('textarea', { maxlength: '2000' }); detail.value = s?.detail || '';
  const circle = h('select', {},
    ['public', 'intercesseurs', 'equipe'].map((c) => h('option', { value: c, selected: (s?.circle || prefill.circle || 'intercesseurs') === c }, CIRCLE_LABEL[c])));
  const notify = h('input', { type: 'checkbox', checked: true, style: 'min-height: 0; width: 22px; height: 22px' });
  const submit = h('button', { class: 'btn primary block', type: 'submit' }, s ? 'Enregistrer' : 'Publier le sujet');

  mount(
    h('button', { class: 'btn link', onclick: () => { state.tab = 'sujets'; render(); } }, '← Retour'),
    h('h1', {}, s ? 'Modifier le sujet' : 'Nouveau sujet'),
    h('form', {
      onsubmit: async (e) => {
        e.preventDefault(); err.textContent = ''; submit.disabled = true;
        const data = { title: title.value.trim(), detail: detail.value.trim(), circle: circle.value };
        try {
          if (s) await updateDoc(doc(db, 'subjects', s.id), data);
          else await addDoc(collection(db, 'subjects'), {
            ...data, status: 'en_cours', prayedBy: [], author: state.profile.name || '', authorUid: state.user.uid,
            notifyPending: notify.checked, createdAt: serverTimestamp()
          });
          toast(s ? 'Sujet modifié.' : 'Sujet publié.');
          state.tab = 'sujets'; render();
        } catch (e2) { err.textContent = frError(e2); submit.disabled = false; }
      }
    },
      h('label', {}, 'Titre', title),
      h('label', {}, 'Détails (facultatif)', detail),
      h('label', {}, 'Qui peut le voir ?', circle),
      s ? null : h('label', { style: 'flex-direction: row; align-items: center; gap: 10px; font-weight: 500' },
        notify, 'Envoyer une notification aux personnes concernées'),
      h('div', { class: 'notice' },
        h('strong', {}, 'Sécurité : '),
        'Nos enfants et nos ados sont missionnaires avec nous : on peut parler d’eux et prier pour eux. En Public : pas de gros plan sur leur visage, ni prénom ni lieu précis. Prénoms et détails : cercles Intercesseurs ou Équipe. Les lieux sensibles restent dans le cercle Équipe.'),
      err, submit),
    s ? h('button', {
      class: 'btn block', onclick: async () => {
        if (!confirm('Supprimer définitivement ce sujet ?')) return;
        try { await deleteDoc(doc(db, 'subjects', s.id)); toast('Sujet supprimé.'); state.tab = 'sujets'; render(); }
        catch (e) { toast(frError(e)); }
      }
    }, 'Supprimer ce sujet') : null
  );
}

function viewMembres() {
  const groups = ['equipe', 'intercesseur', 'public'];
  mount(
    h('h1', {}, 'Membres'),
    h('p', { class: 'muted small' }, 'Chaque nouvelle inscription arrive en « Abonné·e ». Choisis ici le cercle de chacun.'),
    groups.map((g) => {
      const people = state.members.filter((m) => m.role === g);
      return h('section', { class: 'card' },
        h('h2', {}, `${ROLE_LABEL[g]} (${people.length})`),
        people.length ? people.map((m) => {
          const sel = h('select', {
            'aria-label': `Cercle de ${m.name}`,
            onchange: async (e) => {
              if (m.id === state.user.uid && e.target.value !== 'equipe' &&
                  !confirm('Tu vas retirer tes propres droits d’équipe. Continuer ?')) { e.target.value = m.role; return; }
              try { await updateDoc(doc(db, 'users', m.id), { role: e.target.value }); toast(`${m.name} : ${ROLE_LABEL[e.target.value]}`); }
              catch (e2) { toast(frError(e2)); e.target.value = m.role; }
            }
          }, groups.map((r) => h('option', { value: r, selected: m.role === r }, ROLE_LABEL[r])));
          const editorBox = (isEditor() && m.role === 'equipe') ? h('label', { style: 'flex-direction: row; align-items: center; gap: 8px; font-weight: 500; font-size: 13px' },
            h('input', {
              type: 'checkbox', checked: m.editor === true, style: 'min-height: 0; width: 20px; height: 20px',
              onchange: async (e) => {
                if (m.id === state.user.uid && !e.target.checked &&
                    !confirm('Tu ne pourras plus publier de nouvelles. Continuer ?')) { e.target.checked = true; return; }
                try { await updateDoc(doc(db, 'users', m.id), { editor: e.target.checked }); toast(e.target.checked ? `${m.name} peut publier les nouvelles.` : `${m.name} ne publie plus les nouvelles.`); }
                catch (e2) { toast(frError(e2)); e.target.checked = !e.target.checked; }
              }
            }), 'Publie les nouvelles') : null;
          return h('div', { class: 'member' },
            h('div', {}, h('div', {}, h('strong', {}, m.name || '—')), h('div', { class: 'small muted' }, m.email || ''), editorBox),
            sel);
        }) : h('p', { class: 'small muted' }, 'Personne pour l’instant.'));
    })
  );
}

function viewProfil() {
  mount(
    h('h1', {}, 'Mon profil'),
    h('div', { class: 'card' },
      h('strong', {}, state.profile.name || ''),
      h('span', { class: 'muted small' }, state.profile.email || ''),
      h('span', {}, 'Cercle : ', h('strong', {}, ROLE_LABEL[state.profile.role] || state.profile.role))),
    notifCard(true),
    h('button', { class: 'btn block', onclick: () => viewEncourageForm() }, 'Laisser un encouragement à l’équipe'),
    h('button', { class: 'btn block', onclick: () => { localStorage.removeItem(WELCOME_KEY); state.tab = 'accueil'; render(); } }, 'Relire le message de bienvenue'),
    installHint(),
    h('button', { class: 'btn block', onclick: logout }, 'Se déconnecter'),
    h('p', { class: 'small muted center' }, 'OSE. — Une équipe. Un même appel.')
  );
}

// ---------- Navigation ----------
function renderNav() {
  const tabs = [
    ['accueil', 'Accueil', ICON.home],
    ['nouvelles', 'Nouvelles', ICON.news],
    ['sujets', 'Prières', ICON.list],
    isEquipe() ? ['membres', 'Membres', ICON.people] : null,
    ['profil', 'Profil', ICON.user]
  ].filter(Boolean);
  $nav.style.setProperty('--cols', tabs.length);
  $nav.replaceChildren(...tabs.map(([id, label, icon]) => h('button', {
    'aria-current': state.tab === id ? 'page' : null,
    onclick: () => { state.tab = id; render(); }
  }, svg(icon), label)));
  $nav.hidden = false;
}

function render() {
  if (!state.user || !state.profile) return;
  state.inForm = false;
  renderNav();
  ({ accueil: viewAccueil, nouvelles: viewNouvelles, sujets: viewSujets, encouragements: isEquipe() ? viewEncouragements : viewAccueil, membres: isEquipe() ? viewMembres : viewAccueil, profil: viewProfil }[state.tab] || viewAccueil)();
}

// ---------- Démarrage ----------
onAuthStateChanged(auth, async (user) => {
  stopListeners();
  state.user = user; state.profile = null; state.subjects = []; state.members = []; state.tab = 'accueil';
  if (!user) { viewAuth('login'); return; }
  if (state.signingUp) return; // le formulaire d'inscription termine lui-même (création du profil)
  try { await loadProfile(user); }
  catch (e) { mount(h('p', { class: 'error' }, frError(e)), h('button', { class: 'btn', onclick: () => signOut(auth) }, 'Se déconnecter')); }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
