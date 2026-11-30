/* keygate.js — キー・ターミナルの登録簿から、トークンと API キーを受け取る部品（各アプリにコピーして使う）
 * 正本は key-terminal-dev の keygate.js
 *
 * キー・ターミナル（https://kyunkyunpeachdisco-maker.github.io/key-terminal/）は、同じ github.io の
 * localStorage に登録簿を置く。同じ github.io のアプリは、この部品でそれを読む
 *
 * 使い方
 *   keygate.getToken('owner/repo', 'owner-rw')  // そのリポジトリのトークン。無ければ null
 *   keygate.getApiKey('gemini')                 // サービスの API キー。無ければ null
 *   keygate.findRepo('honkowa-soup')            // そのアプリ用に登録したリポジトリ（'owner/repo'）。無ければ null
 *   keygate.getTokenInfo('owner/repo', 'owner-rw') // 値は返さず { repo, role, expires }。無ければ null（画面に「登録済み・期限」を出す）
 *   keygate.getKeyInfo('gemini')                // 値は返さず { service, expires }。無ければ null
 *   keygate.setupUrl({ app: 'honkowa-soup', role: 'owner-rw', back: location.href })
 *                                               // ターミナルの設定画面のアドレス。未登録のときに画面に出す
 *   keygate.receiveUrl({ back: location.href }) // ほかの端末から送ってもらう入口（AI のブラウザで開いたときなど）
 * アプリの決まり：トークン・キーは**ターミナルの値を優先**し、無いときだけアプリが前から保存している値を使う。
 *   アプリには入力欄と発行の手順を置かず、状況（登録済み・期限）とターミナルへのボタンだけを出す
 * 役割（role）：'owner-rw'（自分用・読み書き）／'friend-ro'（友達に渡す・読むだけ）／'friend-rw'（友達に渡す・読み書き）
 * サービス（service）：'gemini' 'groq' 'anthropic' 'openai' 'openrouter' 'youtube' 'gtts'
 *
 * 気をつけること
 *   - 受け取った値を画面の文・ログ・URL に出さない
 *   - 同じ github.io のアプリは互いの保存を読める（安全の仕切りではない）。仕切りはトークンをリポジトリごとに発行することで作る
 */
(function () {
  'use strict';
  const TERMINAL = 'https://kyunkyunpeachdisco-maker.github.io/key-terminal/';
  const LEDGER = 'key-terminal-ledger', SECRETS = 'key-terminal-secrets';
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const norm = s => String(s || '').trim().toLowerCase();

  function getToken(repo, role) {
    const l = read(LEDGER), s = read(SECRETS);
    if (!l || !s || !Array.isArray(l.tokens)) return null;
    const r = norm(repo), ro = role || 'owner-rw';
    const t = l.tokens.find(x => norm(x.repo) === r && x.role === ro && s[x.id]);
    return t ? s[t.id] : null;
  }
  function getApiKey(service) {
    const l = read(LEDGER), s = read(SECRETS);
    if (!l || !s || !Array.isArray(l.keys)) return null;
    const k = l.keys.find(x => x.service === service && s[x.id]);
    return k ? s[k.id] : null;
  }
  function findRepo(app) {
    const l = read(LEDGER);
    if (!l || !Array.isArray(l.repos)) return null;
    const r = l.repos.find(x => x.app === app);
    return r ? r.repo : null;
  }
  // 値は返さず、登録の様子だけ（画面に「登録済み・期限」を出すため）。無ければ null。expires は 'YYYY-MM-DD'・'none'（期限なし）・''（不明）
  function getTokenInfo(repo, role) {
    const l = read(LEDGER), s = read(SECRETS);
    if (!l || !s || !Array.isArray(l.tokens)) return null;
    const r = norm(repo), ro = role || 'owner-rw';
    const t = l.tokens.find(x => norm(x.repo) === r && x.role === ro && s[x.id]);
    return t ? { repo: t.repo, role: t.role, expires: t.expires || '' } : null;
  }
  function getKeyInfo(service) {
    const l = read(LEDGER), s = read(SECRETS);
    if (!l || !s || !Array.isArray(l.keys)) return null;
    const k = l.keys.find(x => x.service === service && s[x.id]);
    return k ? { service: k.service, expires: k.expires || '' } : null;
  }
  // ほかの端末から送ってもらう入口（AI のブラウザで開いたときなど）。受け取ったあと back へ戻れる
  function receiveUrl({ back } = {}) {
    const p = new URLSearchParams();
    if (back) p.set('back', back);
    return TERMINAL + '#receive' + (back ? '?' + p.toString() : '');
  }
  function setupUrl({ app, role, service, back } = {}) {
    const p = new URLSearchParams();
    if (app) p.set('app', app);
    if (role) p.set('role', role);
    if (service) p.set('service', service);
    if (back) p.set('back', back);
    return TERMINAL + '#setup?' + p.toString();
  }
  window.keygate = { getToken, getApiKey, findRepo, getTokenInfo, getKeyInfo, setupUrl, receiveUrl, TERMINAL };
})();
