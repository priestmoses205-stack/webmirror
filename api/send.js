const nodemailer = require('nodemailer');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const b = req.body || {};
  const need = ['host', 'from', 'to', 'subject', 'html'];
  for (const k of need) if (!b[k]) return res.status(400).json({ error: 'missing ' + k });

  try {
    const port = Number(b.port || 587);
    const transport = nodemailer.createTransport({
      host: b.host,
      port,
      secure: port === 465,
      auth: b.user ? { user: b.user, pass: b.pass || '' } : undefined,
    });
    const info = await transport.sendMail({
      from: b.from,
      to: b.to,
      subject: b.subject,
      html: b.html,
    });
    return res.status(200).json({ ok: true, id: info.messageId });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
