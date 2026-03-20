const express = require('express');
const multer = require('multer');
const fs = require('fs');

const app = express();
const upload = multer({ dest: 'uploads/' });

app.use(express.json());

const OLLAMA_BASE = 'http://localhost:11434';
const MODEL = 'maternion/LightOnOCR-2';

// POST /chat — text chat
app.post('/chat', async (req, res) => {
  const { message, history } = req.body;

  if (!message) {
    return res.status(400).json({ error: 'message is required' });
  }

  const messages = [
    ...(Array.isArray(history) ? history : []),
    { role: 'user', content: message },
  ];

  try {
    const ollamaRes = await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, messages, stream: false }),
    });

    if (!ollamaRes.ok) {
      const err = await ollamaRes.text();
      return res.status(502).json({ error: 'Ollama error', detail: err });
    }

    const data = await ollamaRes.json();
    const reply = data.message?.content ?? '';

    res.json({
      reply,
      history: [...messages, { role: 'assistant', content: reply }],
    });
  } catch (err) {
    res.status(503).json({ error: 'Could not reach Ollama', detail: err.message });
  }
});

// POST /ocr — upload an image and get OCR text back
app.post('/ocr', upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'image file is required (field name: image)' });
  }

  const prompt = req.body.prompt || 'Extract all text from this image. Return only the extracted text.';
  let imageBase64;

  try {
    imageBase64 = fs.readFileSync(req.file.path).toString('base64');
  } catch (err) {
    return res.status(500).json({ error: 'Failed to read uploaded file', detail: err.message });
  } finally {
    fs.unlink(req.file.path, () => {});
  }

  const mimeType = req.file.mimetype || 'image/png';

  try {
    const ollamaRes = await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        stream: false,
        messages: [
          {
            role: 'user',
            content: prompt,
            images: [imageBase64],
          },
        ],
      }),
    });

    if (!ollamaRes.ok) {
      const err = await ollamaRes.text();
      return res.status(502).json({ error: 'Ollama error', detail: err });
    }

    const data = await ollamaRes.json();
    const text = data.message?.content ?? '';

    res.json({ text });
  } catch (err) {
    res.status(503).json({ error: 'Could not reach Ollama', detail: err.message });
  }
});

// GET /health
app.get('/health', async (_req, res) => {
  try {
    const r = await fetch(`${OLLAMA_BASE}/api/tags`);
    const data = await r.json();
    const models = data.models?.map((m) => m.name) ?? [];
    const modelReady = models.some((m) => m.startsWith('maternion/LightOnOCR-2'));
    res.json({ status: 'ok', ollamaReachable: true, modelReady, models });
  } catch {
    res.status(503).json({ status: 'degraded', ollamaReachable: false });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Ollama API bridge running on http://localhost:${PORT}`);
  console.log(`  Model : ${MODEL}`);
  console.log(`  Ollama: ${OLLAMA_BASE}`);
});
