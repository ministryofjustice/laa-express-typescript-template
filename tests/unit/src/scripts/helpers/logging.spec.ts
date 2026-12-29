/**
 * @description Tests for correlation IDs and request logging
 */

import { expect } from 'chai';
import express from 'express';
import request from 'supertest';
import {
  correlationIdMiddleware,
  getCorrelationId,
  CORRELATION_ID_HEADER,
  REQUEST_ID_HEADER,
  REQUEST_ID_FROM_CLA,
} from '#middleware/correlationIdMiddleware.js';
import { stripQuery, requestLogLevel } from '#src/scripts/helpers/logging.js';
import { createApiMiddleware } from '#src/middleware/apiMiddleware.js';
import type { InternalAxiosRequestConfig } from 'axios';

describe('correlationIdMiddleware', () => {
  const app = express();
  app.use(correlationIdMiddleware);
  app.get('/', (_req, res) => {
    res.send(getCorrelationId());
  });

  it('generates a correlation ID and returns it in the response header', async () => {
    const response = await request(app).get('/');
    const header = response.headers[CORRELATION_ID_HEADER.toLowerCase()];

    expect(header).to.match(/^[0-9a-f-]{36}$/);
    expect(response.text).to.equal(header);
  });

  it('generates a different ID for each request', async () => {
    const first = await request(app).get('/');
    const second = await request(app).get('/');

    expect(first.text).to.not.equal(second.text);
  });

  for (const [header, id] of [
    [REQUEST_ID_HEADER, 'valid.Request_ID-123'],
    [REQUEST_ID_FROM_CLA, 'request_from_cla-456'],
    [CORRELATION_ID_HEADER, 'legacy.request-id_789'],
  ] as const) {
    it(`preserves a valid ${header} header`, async () => {
      const response = await request(app).get('/').set(header, id);

      expect(response.headers[REQUEST_ID_HEADER.toLowerCase()]).to.equal(id);
      expect(response.headers[CORRELATION_ID_HEADER.toLowerCase()]).to.equal(id);
      expect(response.text).to.equal(id);
    });
  }

  for (const id of ['', 'invalid/id', 'a'.repeat(129)]) {
    it(`replaces an invalid incoming request ID`, async () => {
      const response = await request(app).get('/').set(REQUEST_ID_HEADER, id);

      const forwardedId = response.headers[REQUEST_ID_HEADER.toLowerCase()];
      expect(forwardedId).to.match(/^[0-9a-f-]{36}$/);
      expect(response.text).to.equal(forwardedId);
    });
  }

  it('forwards the correlation ID to outbound axios calls', async () => {
    const outboundApp = express();
    outboundApp.use(correlationIdMiddleware);
    outboundApp.use(createApiMiddleware({ enableLogging: false }));
    outboundApp.get('/', async (req, res) => {
      const response = await req.axiosMiddleware.axiosInstance.get('/api', {
        adapter: async (config: InternalAxiosRequestConfig) => ({
          data: config.headers.get(REQUEST_ID_HEADER),
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        }),
      });
      res.send(response.data);
    });

    const response = await request(outboundApp).get('/').set(REQUEST_ID_HEADER, 'outbound-request-123');

    expect(response.headers[REQUEST_ID_HEADER.toLowerCase()]).to.equal('outbound-request-123');
    expect(response.text).to.equal('outbound-request-123');
  });

  it('returns undefined outside a request', () => {
    expect(getCorrelationId()).to.be.undefined;
  });
});

describe('stripQuery', () => {
  it('removes the query string so query parameters are never logged', () => {
    expect(stripQuery('/search?name=Jane+Doe')).to.equal('/search');
    expect(stripQuery('/users/1')).to.equal('/users/1');
    expect(stripQuery(undefined)).to.equal('');
  });
});

describe('requestLogLevel', () => {
  it('logs server errors at error, client errors at warn and everything else at info', () => {
    expect(requestLogLevel(200)).to.equal('info');
    expect(requestLogLevel(302)).to.equal('info');
    expect(requestLogLevel(404)).to.equal('warn');
    expect(requestLogLevel(500)).to.equal('error');
    expect(requestLogLevel(200, new Error('boom'))).to.equal('error');
  });
});
