import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));

  // Lightweight endpoint to capture verified request IP and User-Agent for audit trail records
  app.get('/api/client-info', (req: Request, res: Response) => {
    const forwarded = req.headers['x-forwarded-for'];
    let ipAddress = '';
    if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
      ipAddress = forwarded.split(',')[0].trim();
    } else if (Array.isArray(forwarded) && forwarded.length > 0) {
      ipAddress = forwarded[0].trim();
    } else {
      ipAddress = req.ip || req.socket.remoteAddress || 'Unknown';
    }

    // Normalize IPv6-mapped IPv4 addresses for cleaner legal audit logs
    if (ipAddress.startsWith('::ffff:')) {
      ipAddress = ipAddress.slice(7);
    }

    const userAgent =
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 380)
        : 'Unknown Browser';

    res.json({
      ipAddress: ipAddress.slice(0, 96) || 'Unknown',
      userAgent,
      serverTimestampUtc: new Date().toISOString(),
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`SignVault server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
