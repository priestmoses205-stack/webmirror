module.exports = async function (req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  var u = (req.query && req.query.url) || '';
  if (!u || !/^https?:\/\//i.test(u)) { res.status(400).send('url required'); return; }
  try {
    var ctl = new AbortController();
    var t = setTimeout(function () { ctl.abort(); }, 12000);
    var r = await fetch(u, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,text/css,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      redirect: 'follow',
      signal: ctl.signal
    });
    clearTimeout(t);
    var body = await r.text();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=60');
    res.status(200).send(body);
  } catch (e) {
    res.status(502).send('fetch failed: ' + (e && e.message ? e.message : e));
  }
};
