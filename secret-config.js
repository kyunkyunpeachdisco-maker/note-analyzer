// secret-config.js — 送るページ（secret.html）に出してよい欄（説明の正本は game-relay の client/secret/secret-config.js）
window.SECRET_APP = {
  app: 'note-analyzer',
  name: 'note-analyzer',
  fields: [
    { k: 'github-pat', label: 'GitHub のトークン（PAT）', kind: 'secret', ls: 'note-analyzer-github-pat', optional: true, placeholder: 'github_pat_…', keyUrl: 'https://github.com/settings/personal-access-tokens/new?name=note-analyzer' },
    { k: 'data-repo', label: 'データのリポジトリ', kind: 'repo', ls: 'note-analyzer-repo-slug', optional: true, placeholder: '例: yourname/note-analyzer-data' },
    { k: 'gemini-api-key', label: 'Gemini の API キー', kind: 'secret', ls: 'gemini-api-key', optional: true, placeholder: 'AIza…', keyUrl: 'https://aistudio.google.com/apikey' },
    { k: 'anthropic-api-key', label: 'Claude の API キー', kind: 'secret', ls: 'anthropic-api-key', optional: true, placeholder: 'sk-ant-…', keyUrl: 'https://console.anthropic.com/settings/keys' },
  ],
};
