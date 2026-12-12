'use strict';

const Plotly = require('../../lib/core-lean');

Plotly.toImage = require('../../src/plot_api/to_image');
Plotly.downloadImage = require('../../src/snapshot/download');

Plotly.register([
    require('../../src/components/modebar'),
    { moduleType: 'apiMethod', name: 'toImage', fn: Plotly.toImage },
    { moduleType: 'apiMethod', name: 'downloadImage', fn: Plotly.downloadImage }
]);

module.exports = Plotly;
