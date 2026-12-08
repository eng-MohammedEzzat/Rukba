'use strict';

function info(event, context = {}) {
  console.info(new Date().toISOString(), event, context);
}

function error(event, failure, context = {}) {
  // Error messages can contain database credentials, tokens, or request values.
  const stack = typeof failure?.stack === 'string'
    ? failure.stack.split('\n').filter((line) => /^\s+at /.test(line)).join('\n')
    : undefined;
  console.error(new Date().toISOString(), event, {
    ...context,
    errorType: failure?.name || 'Error',
    errorCode: failure?.code,
    stack,
  });
}

module.exports = { info, error };
