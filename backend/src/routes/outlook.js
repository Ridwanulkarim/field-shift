import { Router } from 'express';

// GET /api/districts/:slug/outlook
// Rain and temperature forecast for the next 7 Bangladesh days at the district centre (Meteomatics, commercial, not NASA).
// Separate from the planting-window advisory and never used by it. 404 unknown district; 503 OUTLOOK_UNAVAILABLE when there is
// neither a live forecast nor a saved one under 48 hours old.
export function createOutlookRouter(outlookService) {
  const router = Router();
  router.get('/districts/:slug/outlook', async (req, res) => {
    const result = await outlookService.get(req.params.slug);
    res.set('Cache-Control', 'public, max-age=600');
    res.json(result);
  });
  return router;
}
