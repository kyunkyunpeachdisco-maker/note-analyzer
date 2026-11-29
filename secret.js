// secret.js — トークンやキーを、アプリの別の画面（AI が開いた画面など）へ暗号にして送るページの動き（送る側）
// 正本は game-relay の client/secret/。secret.html・secret-config.js と組で、各アプリの公開ページに置く（受け取る側は secret-receive.js）
// #s=<部屋>&k=<受け取る画面の鍵>&f=<欄,欄> で開く。欄は secret-config.js にあるものだけを出す
// この端末に保存してある値（同じ github.io の、そのアプリの記憶）があれば、欄ごとに印を付けて、それを送れる。印を付けなければ送らない
(() => {
  const RELAY = 'wss://game-relay.game-relay-worker.workers.dev';
  const A = window.SECRET_APP || {};
  // アドレスの # 以降（部屋・受け取る画面の鍵・欄の名前。秘密ではない）は、このタブの間だけ覚えておく。
  // 取得先のページへ行って戻ったときにタブが読み込み直されても、同じアドレスの続きができるように
  const SS = 'secret-link-' + (A.app || '');
  let hash = location.hash.slice(1);
  try { if(hash) sessionStorage.setItem(SS, hash); else hash = sessionStorage.getItem(SS) || ''; } catch(e){}
  const q = new URLSearchParams(hash);
  const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const enc = new TextEncoder();
  const $ = id => document.getElementById(id);
  const ECDH = { name:'ECDH', namedCurve:'P-256' };
  const repoSlug = s => (String(s).trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//, '').replace(/^github\.com\//, '')
    .replace(/\.git$/, '').match(/^[\w.-]+\/[\w.-]+/) || [''])[0];
  // f.json：アプリが JSON.stringify して保存しているとき
  const saved = f => { try { const v = localStorage.getItem(f.ls || '') || ''; return f.json && v ? String(JSON.parse(v) || '') : v; } catch(e){ return ''; } };
  const say = (t, bad) => { const e = $('note'); e.textContent = t; e.style.color = bad ? '#b00' : '#666'; };

  const room = q.get('s') || '', k = q.get('k') || '';
  const want = (q.get('f') || '').split(',');
  addEventListener('hashchange', () => location.reload()); // 同じタブで次のページのアドレスを開いたとき
  history.replaceState(null, '', location.pathname + location.search); // 鍵を、アドレス欄と履歴に残さない
  if(A.name) { document.title = A.name + ' に送る'; $('title').textContent = A.name + ' に送る'; }
  const fields = (A.fields || []).filter(f => want.includes(f.k));
  const roomRe = new RegExp('^' + (A.app || '-') + '-secret-[a-f0-9]{24}$');
  if(!window.isSecureContext || !window.crypto || !crypto.subtle){ $('form').hidden = true; say('このページは、https か localhost で開いたときだけ使えます。', true); return; }
  if(!roomRe.test(room) || !/^[A-Za-z0-9_-]{80,100}$/.test(k) || !fields.length || fields.length !== want.length){
    $('form').hidden = true; say('このページのアドレスが、途中で切れています。AI に、ページのアドレスをもう一度頼んでください。', true); return;
  }
  // 欄の形を確かめて、整えた値を返す。合わなければ ''（受け取る側の secret-receive.js と同じ決まり）
  const clean = (f, v) => {
    v = String(v == null ? '' : v).trim();
    if(f.kind === 'repo') return repoSlug(v);
    if(f.kind === 'secret') return /^[\x21-\x7e]{1,500}$/.test(v) ? v : '';
    return v.length <= 500 && !/[\x00-\x1f]/.test(v) ? v : '';
  };
  // 欄を作る。この端末に値があれば、「保存してある値を送る」の印を出す。印を付けたときだけ送る（このページのアドレスは誰でも作れるので、黙っては送らない）
  const box = $('fields');
  for(const f of fields){
    const sv = saved(f);
    const lab = document.createElement('label'); lab.textContent = f.label + (f.optional ? '（空でもよい）' : ''); lab.htmlFor = 'f-' + f.k; lab.style.cssText = 'display:block;margin-top:12px';
    const inp = document.createElement('input');
    inp.id = 'f-' + f.k; inp.type = f.kind === 'secret' ? 'password' : 'text';
    inp.autocomplete = 'off'; inp.setAttribute('autocapitalize', 'off'); inp.setAttribute('autocorrect', 'off'); inp.spellcheck = false;
    inp.style.cssText = 'font-size:16px;width:100%;padding:8px;box-sizing:border-box';
    inp.placeholder = f.placeholder || '';
    box.append(lab, inp);
    if(f.keyUrl){
      const p = document.createElement('div'), a = document.createElement('a');
      p.style.cssText = 'font-size:13px;color:#666;word-break:break-all'; p.textContent = '取得先: ';
      a.href = a.textContent = f.keyUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.append(a); box.append(p);
    } else if(f.kind === 'secret'){
      // 決まり：キーやトークンの欄には、発行するページを必ず添える。書き忘れを、見える形で知らせる
      const p = document.createElement('div'); p.style.cssText = 'font-size:13px;color:#b00';
      p.textContent = '取得先が書かれていません（アプリを作った人へ：secret-config.js のこの欄に keyUrl を書いてください）'; box.append(p);
    }
    if(sv){
      const l2 = document.createElement('label'), cb = document.createElement('input');
      cb.type = 'checkbox'; cb.id = 's-' + f.k; cb.style.cssText = 'width:auto;margin-right:6px';
      cb.autocomplete = 'off'; cb.checked = false;   // 読み込み直しで、ブラウザが前の印を戻さないように
      cb.onchange = () => { inp.disabled = cb.checked; if(cb.checked) inp.value = ''; };
      l2.style.cssText = 'display:block;font-size:14px';
      l2.append(cb, 'この端末に保存してある値を送る' + (f.kind === 'secret' ? '' : '（' + sv + '）'));
      box.append(l2);
    }
  }

  $('form').onsubmit = async ev => {
    ev.preventDefault();
    const values = {};
    for(const f of fields){
      const cb = $('s-' + f.k), raw = cb && cb.checked ? saved(f) : $('f-' + f.k).value.trim();
      if(!raw){ if(f.optional) continue; say(f.label + 'を入れてから、［送る］を押してください。', true); return; }
      const v = clean(f, raw);
      if(!v){ say(f.label + 'の形が違います' + (f.kind === 'repo' ? '（「ユーザー名/リポジトリ名」か、リポジトリのページの URL で入れます）' : f.kind === 'secret' ? '（空白や全角の文字が混じっていないか、長すぎないか、確かめてください）' : '（500文字までで、改行なしで入れます）') + '。', true); return; }
      values[f.k] = v;
    }
    if(!Object.keys(values).length){ say('送るものがありません。どれかの欄に入れるか、「保存してある値を送る」に印を付けてください。', true); return; }
    $('go').disabled = true; say('送っています…');
    try {
      const seatPub = await crypto.subtle.importKey('raw', unb64u(k), ECDH, false, []);
      const eph = await crypto.subtle.generateKey(ECDH, false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name:'ECDH', public:seatPub }, eph.privateKey, 256);
      const ikm = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name:'HKDF', hash:'SHA-256', salt:enc.encode(room), info:enc.encode('app-secret v1 ' + A.app) }, ikm, { name:'AES-GCM', length:256 }, false, ['encrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const msg = { v:1, e:b64u(await crypto.subtle.exportKey('raw', eph.publicKey)), i:b64u(iv), c:b64u(await crypto.subtle.encrypt({ name:'AES-GCM', iv, additionalData:enc.encode(room) }, key, enc.encode(JSON.stringify(values)))) };
      const ws = new WebSocket(RELAY + '/room/' + room + '?role=guest');
      let fin = false, limit = 0;
      const GONE = '受け取る画面が、もう待っていません（待つのをやめたか、もう受け取っています）。AI に、ページのアドレスをもう一度頼んでください。';
      const end = (t, bad) => { if(fin) return; fin = true; clearTimeout(limit); say(t, bad); $('go').disabled = !bad; try { ws.close(); } catch(e){} };
      limit = setTimeout(() => end(GONE, true), 20000);
      ws.onmessage = ev2 => {
        const m = String(ev2.data);
        if(m[0] === 'c'){ try { const o = JSON.parse(m.slice(1)); if(o.t === 'open') ws.send('d' + JSON.stringify(msg)); else if(o.t === 'error' || o.t === 'close') end(GONE, true); } catch(e){} return; }
        if(m[0] === 'd'){
          clearTimeout(limit); let o = {}; try { o = JSON.parse(m.slice(1)); } catch(e){}
          if(o.ok){ for(const f of fields) $('f-' + f.k).value = ''; $('form').hidden = true; try { sessionStorage.removeItem(SS); } catch(e){} end('送りました。AI との会話に戻ってください。'); }
          else if(o.why === 'save') end('届きましたが、受け取る画面で保存できませんでした。AI に様子を聞いて、ページのアドレスをもう一度頼んでください。', true);
          else end('受け取る画面が、送ったものを読めませんでした。入れた値を確かめて、もう一度送ってください。', true);
        }
      };
      ws.onerror = () => end('中継のサーバーにつながりません。つながりやすい所で、もう一度送ってください。', true);
      // 4000番台は、中継役が「相手がいない」と閉じたとき。それ以外は、回線が切れたとき
      ws.onclose = ev => end(ev && ev.code >= 4000 ? GONE : '返事が来る前に、中継のサーバーとの接続が切れました。つながりやすい所で、もう一度送ってください。', true);
    } catch(e){ $('go').disabled = false; say('送れませんでした。AI に、ページのアドレスをもう一度頼んでください。', true); }
  };
})();
