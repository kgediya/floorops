import { createServer } from 'vite';
import { app } from './index.mjs';

const port = Number(process.env.PORT || 5173);
const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
app.use(vite.middlewares);
app.listen(port, '0.0.0.0', () => console.log(`FloorOps at http://127.0.0.1:${port}`));
