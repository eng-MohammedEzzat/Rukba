'use strict';

const http = require('http');

async function startMockRoutingProvider() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const coordinates = url.pathname.split('/').at(-1).split(';')
      .map(pair => pair.split(',').map(Number));
    res.setHeader('Content-Type', 'application/json');
    if (coordinates[0][0] === 0) {
      res.writeHead(400).end(JSON.stringify({ code: 'NoRoute' }));
      return;
    }
    res.end(JSON.stringify({ code: 'Ok',
      routes: [{ geometry: { type: 'LineString', coordinates }, distance: 2000.4, duration: 181 }],
      waypoints: coordinates.map(location => ({ location, distance: 0 })),
    }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}

module.exports = { startMockRoutingProvider };
