import { Router } from 'express';
import { notFound } from '../utils/http.js';
import { analysisRouter } from './analysis.js';
import { articlesRouter } from './articles.js';
import { accountRouter, authRouter } from './auth.js';
import { assessmentsRouter, destinationsRouter, photosRouter } from './destinations.js';
import { eventsRouter } from './events.js';
import { facilitiesRouter } from './facilities.js';
import { importsRouter } from './imports.js';
import { layersRouter } from './layers.js';
import { placesRouter } from './places.js';
import { reviewsRouter } from './reviews.js';
import { statsRouter } from './stats.js';
import { suggestionsRouter } from './suggestions.js';
import { systemRouter } from './system.js';
import { tripsRouter } from './trips.js';
import { usersRouter } from './users.js';

export const apiRouter = Router();

apiRouter.use('/', systemRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/account', accountRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/destinations', destinationsRouter);
apiRouter.use('/photos', photosRouter);
apiRouter.use('/assessments', assessmentsRouter);
apiRouter.use('/reviews', reviewsRouter);
apiRouter.use('/facilities', facilitiesRouter);
apiRouter.use('/places', placesRouter);
apiRouter.use('/imports', importsRouter);
apiRouter.use('/trips', tripsRouter);
apiRouter.use('/suggestions', suggestionsRouter);
apiRouter.use('/articles', articlesRouter);
apiRouter.use('/events', eventsRouter);
apiRouter.use('/layers', layersRouter);
apiRouter.use('/analysis', analysisRouter);
apiRouter.use('/stats', statsRouter);

apiRouter.use(() => {
  throw notFound('API endpoint');
});
