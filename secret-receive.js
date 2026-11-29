/* secret-receive.js — トークンやキーを、ほかの端末から暗号にして送ってもらう部品（受け取る側。アプリの中で使う）
 * 正本は game-relay の client/secret/。各アプリにコピーして使う（送る側の secret.html・secret.js・secret-config.js と組で）
 *
 * なぜ要るか：AI がアプリを内蔵ブラウザで開いて遊ぶとき、トークンを AI との会話に書かずに、アプリへ入れたい。
 *   スマホからでも入れられるよう、中継役（game-relay の /room）を通す。中継役が見るのは暗号にしたものだけ
 * 動き
 *   1. この画面が使い捨ての鍵（ECDH P-256。元に戻す鍵は取り出せない形）を作り、中継役の部屋でホストとして待つ
 *   2. 送るページのアドレス（secret.html#s=<部屋>&k=<この画面の鍵>&f=<欄>）を onLink に渡す。アプリはそれを画面に出す（AI がユーザーに渡す）
 *   3. 送るページが、その鍵で暗号にして送る（ECDH → HKDF-SHA256（部屋の名前と、使い道の名前を混ぜる）→ AES-GCM）
 *   4. 元に戻して、欄ごとに形を確かめてから onGot に渡す。1回受け取ったら閉じる。読めないものが3回来たら、やめる
 *   5. onGot が済んでから（8秒たっても済まなければ、その時点で）送るページに返事をする。onGot が例外を出したら「保存できなかった」と返す
 * 使い方
 *   const stop = secretReceive({
 *     app: 'drive-wipe',                         // 部屋の名前と鍵の作り方に混ぜる。secret-config.js の app と同じに
 *     fields: SECRET_APP.fields.filter(f => ['data-repo', 'github-pat'].includes(f.k)),   // 送ってほしい欄（secret-config.js から選ぶ）
 *     onLink: url => …,                          // 送るページのアドレス。画面に出す
 *     onState: (text, kind) => …,                // 状態の文。kind は ''（待っている）/ 'busy'（届いた。保存している）/ 'ok' / 'warn' / 'err'
 *                                                // kind が空でなければ、渡したアドレスはもう使えない（画面から消す）
 *     onGot: values => …,                        // { 'data-repo': 'owner/repo', 'github-pat': '…' }。保存はアプリがする。値を画面の文に出さない
 *                                                // 保存できなかったら throw する（送った人と、この画面の両方に伝わる）。alert・confirm は出さない（AI のブラウザが止まる）
 *                                                // 文字列を返すと、それが 'ok' の文になる（返さなければ「受け取りました。」）
 *     （欄に optional: true があれば、送る人が空にしてよい。そのときは values にその名前が入らない）
 *   });
 *   stop() で待つのをやめる（届いたあと、返事を送る前に呼ばれたときは、返事を送ってから閉じる）。page（既定 'secret.html'）・minutes（既定15）も渡せる
 * 気をつけること
 *   - https か localhost で開いた画面でだけ使える（暗号の部品がそこでしか動かない。中継役も、許したページからしか受け付けない）
 *   - 送るページのアドレスは、誰でも作れる（受け取る相手が本物かは確かめられない）。そのため送るページは、保存してある値を、欄ごとに印を付けたときだけ送る
 *   - app は32文字まで（部屋の名前が、中継役の決まりの64文字に収まるように）
 */
(function () {
  'use strict';
  const RELAY = 'wss://game-relay.game-relay-worker.workers.dev';
  const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
  const repoSlug = s => (String(s).trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//, '').replace(/^github\.com\//, '')
    .replace(/\.git$/, '').match(/^[\w.-]+\/[\w.-]+/) || [''])[0];
  // 欄の形を確かめて、整えた値を返す。合わなければ ''
  const clean = (f, v) => {
    v = String(v == null ? '' : v).trim();
    if (f.kind === 'repo') return repoSlug(v);
    if (f.kind === 'secret') return /^[\x21-\x7e]{1,500}$/.test(v) ? v : '';
    return v.length <= 500 && !/[\x00-\x1f]/.test(v) ? v : '';
  };

  window.secretReceive = function ({ app, fields, page = 'secret.html', minutes = 15, onLink = () => {}, onState = () => {}, onGot = () => {} }) {
    const te = new TextEncoder(), ECDH = { name: 'ECDH', namedCurve: 'P-256' };
    const room = app + '-secret-' + hex(12), hk = hex(16), until = Date.now() + minutes * 60000;
    let ws = null, timer = 0, tries = 0, done = false, stopped = false, replied = false;
    const close = () => { if (stopped) return; stopped = true; clearInterval(timer); try { ws && ws.close(); } catch (e) {} };
    const stop = () => { if (done && !replied) return; close(); };   // 届いて保存しているあいだは、返事を送るまで閉じない（返事のあと、自分で閉じる）
    const expired = () => { close(); onState(minutes + '分たったので、待つのをやめました。もう一度試してください。', 'warn'); };
    (async () => {
      if (!/^[a-z0-9-]{1,32}$/.test(app) || !fields || !fields.length) throw new Error('使い方が違います');
      if (!window.isSecureContext || !window.crypto || !crypto.subtle) throw new Error('https か localhost で開いた画面でだけ使えます');
      const kp = await crypto.subtle.generateKey(ECDH, false, ['deriveBits']);
      const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
      if (stopped) return;   // 鍵を作っているあいだに、止められた
      onState('中継のサーバーにつないでいます…', '');
      ws = new WebSocket(RELAY + '/room/' + room + '?role=host&key=' + hk);
      ws.onmessage = async ev => {
        const m = String(ev.data);
        if (m === 'pong' || stopped) return;
        if (m[0] === 'c') {
          let o = {}; try { o = JSON.parse(m.slice(1)); } catch (e) {}
          if (o.t === 'open') {
            onLink(new URL(page, location.href).href + '#s=' + room + '&k=' + pub + '&f=' + fields.map(f => f.k).join(','));
            onState('送られてくるのを待っています。', '');
          } else if (o.t === 'error') { close(); onState('中継のサーバーで待てませんでした。もう一度試してください。', 'err'); }
          return;
        }
        if (m[0] !== 'd' || done) return;
        if (Date.now() > until) { expired(); return; }
        const nl = m.indexOf('\n'), cid = m.slice(1, nl), reply = o => { try { ws.send('d' + cid + '\n' + JSON.stringify(o)); } catch (e) {} };
        let values = null;
        try {
          const o = JSON.parse(m.slice(nl + 1));
          if (o.v !== 1) throw 0;   // 作り方の違う版のページから来たもの
          const epk = await crypto.subtle.importKey('raw', unb64u(o.e), ECDH, false, []);
          const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: epk }, kp.privateKey, 256);
          const ikm = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
          const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode(room), info: te.encode('app-secret v1 ' + app) }, ikm, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
          const got = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(o.i), additionalData: te.encode(room) }, key, unb64u(o.c))));
          values = {};
          for (const f of fields) { const v = clean(f, got[f.k]); if (v) values[f.k] = v; else if (got[f.k] != null || !f.optional) throw 0; }
        } catch (e) {
          reply({ ok: 0 });
          if (++tries >= 3) { close(); onState('読めないものが何度も届いたので、待つのをやめました。', 'err'); }
          return;
        }
        if (done || stopped) return;   // 元に戻しているあいだに、別の1通が先に済んだ・止められた
        done = true;
        onState('受け取りました。保存しています…', 'busy');
        const good = r => onState(typeof r === 'string' && r ? r : '受け取りました。', 'ok');
        const bad = e => onState('受け取りましたが、保存できませんでした' + (e && e.message ? '（' + e.message + '）' : '') + '。もう一度試してください。', 'err');
        // 保存が済んでから返事をする。8秒たっても済まなければ、先に「届いた」と返事をして、結果はこの画面にだけ出す
        const work = Promise.resolve().then(() => onGot(values)).then(r => ({ ok: true, r }), e => ({ ok: false, e }));
        const res = await Promise.race([work, new Promise(r => setTimeout(() => r(null), 8000))]);
        values = null;
        reply(res && !res.ok ? { ok: 0, why: 'save' } : { ok: 1 });
        replied = true; setTimeout(close, 1500);
        const fin = res || await work;
        fin.ok ? good(fin.r) : bad(fin.e);
      };
      ws.onclose = () => { if (!done && !stopped) { close(); onState('中継のサーバーとの接続が切れました。もう一度試してください。', 'err'); } };
      timer = setInterval(() => {
        if (done) return;   // 届いたあとは、返事を送ってから自分で閉じる
        if (Date.now() > until) { expired(); return; }
        try { ws.send('ping'); } catch (e) {}
      }, 25000);
    })().catch(e => { close(); onState('待つ準備ができませんでした（' + (e.message || e) + '）。', 'err'); });
    return stop;
  };
})();
