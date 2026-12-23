import request from 'supertest';
import express, { Express, NextFunction, Request, Response } from 'express';
import { createLinkInBioRoutes, DEFAULT_LINK_IN_BIO_THEME } from '../routes/linkInBio';
import { FirestoreDAO } from '../dao/firestore';

jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request & { user?: unknown; effectiveUserId?: string }, _res: Response, next: NextFunction) => {
    req.user = { uid: 'user-1' };
    req.effectiveUserId = 'user-1';
    next();
  },
}));

const USER_ID = 'user-1';

interface LinkInBioDao {
  isPremiumUser: jest.Mock;
  countUserLinkInBioPages: jest.Mock;
  generateLinkInBioPageId: jest.Mock;
  runLinkInBioSlugTransaction: jest.Mock;
  createLinkInBioPage: jest.Mock;
  getLinkInBioPage: jest.Mock;
  updateLinkInBioPage: jest.Mock;
}

describe('Link in bio default theme', () => {
  let app: Express;
  let dao: LinkInBioDao;

  beforeEach(() => {
    jest.clearAllMocks();
    dao = {
      isPremiumUser: jest.fn().mockResolvedValue(false),
      countUserLinkInBioPages: jest.fn().mockResolvedValue(0),
      generateLinkInBioPageId: jest.fn().mockReturnValue('page-1'),
      runLinkInBioSlugTransaction: jest.fn().mockResolvedValue(undefined),
      createLinkInBioPage: jest.fn().mockResolvedValue(undefined),
      getLinkInBioPage: jest.fn(),
      updateLinkInBioPage: jest.fn().mockResolvedValue(undefined),
    };
    app = express();
    app.use(express.json());
    app.use('/link-in-bio', createLinkInBioRoutes(dao as unknown as FirestoreDAO));
  });

  it('saves the Sidecar theme on a new page when no theme is sent', async () => {
    const res = await request(app).post('/link-in-bio/pages').send({ title: 'My Page' });

    expect(res.status).toBe(201);
    expect(dao.createLinkInBioPage).toHaveBeenCalledWith(
      USER_ID,
      'page-1',
      expect.objectContaining({ theme: DEFAULT_LINK_IN_BIO_THEME })
    );
    expect(DEFAULT_LINK_IN_BIO_THEME).toEqual({
      backgroundColor: '#f8f7f4',
      textColor: '#1c1917',
      mutedTextColor: '#5c5650',
      buttonColor: '#ffffff',
      buttonTextColor: '#1c1917',
      buttonBorderColor: '#e8e4de',
      accentColor: '#f97316',
      buttonStyle: 'rounded',
      fontFamily: 'system',
    });
  });

  it('keeps a theme sent by the client, such as Classic', async () => {
    const classic = {
      backgroundColor: '#ffffff',
      textColor: '#000000',
      buttonColor: '#7c3aed',
      buttonTextColor: '#ffffff',
      buttonStyle: 'rounded',
      fontFamily: 'Inter',
    };

    const res = await request(app).post('/link-in-bio/pages').send({ title: 'My Page', theme: classic });

    expect(res.status).toBe(201);
    expect(dao.createLinkInBioPage.mock.calls[0][2].theme).toEqual(classic);
  });

  it('keeps the optional Sidecar colors when a theme is updated', async () => {
    dao.getLinkInBioPage.mockResolvedValue({ exists: true, data: { userId: USER_ID, slug: 'my-page', isPublished: false } });

    const res = await request(app)
      .patch('/link-in-bio/pages/page-1')
      .send({ theme: DEFAULT_LINK_IN_BIO_THEME });

    expect(res.status).toBe(200);
    expect(dao.updateLinkInBioPage).toHaveBeenCalledWith(
      USER_ID,
      'page-1',
      expect.objectContaining({ theme: DEFAULT_LINK_IN_BIO_THEME })
    );
  });
});
