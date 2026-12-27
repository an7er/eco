// Root entry shim: some panels (e.g. Wispbyte's default "index.js") look for a
// startup file in the project root. The real entry point is src/index.js.
require('./src/index.js');
