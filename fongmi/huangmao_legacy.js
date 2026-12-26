const SITE = 'https://www.huangmaodj.com';
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const SRC = '?utm_source=github&utm_medium=fongmi';
const TAG = '黄猫原创';
const CLASSES = [
  { type_id: 'recommend', type_name: '黄猫原创·推荐' },
  { type_id: 'latest', type_name: '黄猫原创·最新' },
  { type_id: 'heat', type_name: '黄猫原创·热播' }
];
const SKIP = /校园|学生|同学|学妹|学姐|高中|初中|少女|萝莉|未成年|母子|父女|兄妹|姐弟|乱伦|亲妈|妈妈|女儿|强奸|迷奸|下药|偷拍|换脸|明星|AI魔改/;
let jar = {};
let jarLoaded = false;

function store(k, v) {
  try {
    if (typeof local === 'undefined') return '';
    if (v === undefined) return local.get('huangmao', k) || '';
    local.set('huangmao', k, v);
  } catch (e) {}
  return '';
}

function loadJar() {
  if (jarLoaded) return;
  jarLoaded = true;
  try {
    const s = store('jar');
    if (s) jar = JSON.parse(s) || {};
  } catch (e) {}
}

function saveCookies(headers) {
  if (!headers) return;
  let list = [];
  for (const k in headers) {
    if (String(k).toLowerCase() !== 'set-cookie') continue;
    const v = headers[k];
    if (Array.isArray(v)) list = list.concat(v);
    else list = list.concat(String(v).split(/\n|,(?=\s*[A-Za-z0-9_]+=)/));
  }
  let changed = false;
  for (const line of list) {
    const m = /^\s*([A-Za-z0-9_]+)=([^;]*)/.exec(String(line));
    if (!m || !/^(hm_|hj_)/.test(m[1])) continue;
    if (m[2]) jar[m[1]] = m[2];
    else delete jar[m[1]];
    changed = true;
  }
  if (changed) store('jar', JSON.stringify(jar));
}

async function call(path, body) {
  loadJar();
  const headers = { 'User-Agent': UA, Accept: 'application/json', Origin: SITE, Referer: SITE + '/' };
  const cookie = Object.keys(jar).map(k => k + '=' + jar[k]).join('; ');
  if (cookie) headers.Cookie = cookie;
  const opts = { method: body === undefined ? 'get' : 'post', headers: headers, timeout: 15000 };
  if (body !== undefined) {
    const payload = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
    opts.body = payload;
    opts.data = payload;
  }
  try {
    const r = await req(SITE + '/api/' + path, opts);
    if (!r) return null;
    saveCookies(r.headers);
    return JSON.parse(String(r.content || 'null'));
  } catch (e) {
    return null;
  }
}

function ok(c) {
  return c && c.original && !SKIP.test(String(c.title || '') + ' ' + (c.tags || []).join(' '));
}

function card(c) {
  const n = c.publishedEpisodeCount || c.episodeCount || 0;
  return { vod_id: c.id, vod_name: c.title, vod_pic: c.posterUrl || '', vod_remarks: '第1集免费' + (n ? ' · 共' + n + '集' : '') };
}

async function list(sort, pg) {
  const page = Math.max(1, parseInt(pg) || 1);
  const d = await call('contents?type=drama&tag=' + encodeURIComponent(TAG) + '&sort=' + sort + '&page=' + page + '&pageSize=24');
  const items = d && Array.isArray(d.items) ? d.items : [];
  const total = d && d.total ? d.total : items.length;
  return { list: items.filter(ok).map(card), page: page, pagecount: Math.max(1, Math.ceil(total / 24)), limit: 24, total: total };
}

export default {
  async init(ext) {
    loadJar();
  },
  async home(filter) {
    return JSON.stringify({ class: CLASSES });
  },
  async homeVod() {
    return JSON.stringify({ list: (await list('recommend', 1)).list });
  },
  async category(tid, pg, filter, extend) {
    const sort = CLASSES.some(c => c.type_id === tid) ? tid : 'recommend';
    return JSON.stringify(await list(sort, pg));
  },
  async detail(id) {
    const c = await call('contents/' + encodeURIComponent(Array.isArray(id) ? id[0] : id));
    if (!ok(c)) return JSON.stringify({ list: [] });
    const eps = (c.episodes || []).filter(e => e.state === 'published');
    const first = eps.find(e => e.number === 1) || eps[0];
    const web = SITE + '/drama/' + c.id + SRC;
    const vod = {
      vod_id: c.id,
      vod_name: c.title,
      vod_pic: c.posterUrl || '',
      type_name: (c.tags || []).filter(t => t !== TAG).join(' '),
      vod_remarks: '第1集免费 · 共' + eps.length + '集',
      vod_content: (c.description || '') + '\n\n本插件为黄猫短剧官方提供，仅限 18 岁以上，只播放免费第 1 集。后续剧集请到官网观看：' + web,
      vod_play_from: '黄猫短剧',
      vod_play_url: first ? '第1集（免费）$' + c.id + '|' + first.id : ''
    };
    return JSON.stringify({ list: [vod] });
  },
  async search(wd, quick, pg) {
    const page = Math.max(1, parseInt(pg) || 1);
    const d = await call('search?q=' + encodeURIComponent(wd || '') + '&type=drama&page=' + page);
    const items = d && Array.isArray(d.items) ? d.items : d && Array.isArray(d.contents) ? d.contents : [];
    return JSON.stringify({ list: items.filter(ok).map(card), page: page, pagecount: page });
  },
  async play(flag, id, vipFlags) {
    const p = String(id).split('|');
    const body = { contentId: p[0], episodeId: p[1] };
    let a = await call('playback/authorize', body);
    if (!a || (!a.allowed && a.reason === 'need_login')) {
      await call('guest', {});
      a = await call('playback/authorize', body);
    }
    const url = a ? (a.allowed && a.playUrl) || a.previewUrl || '' : '';
    return JSON.stringify({ parse: 0, url: url, header: { 'User-Agent': UA } });
  }
};
