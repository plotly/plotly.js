var Shapes = require('../../../src/components/shapes');
var helpers = require('../../../src/components/shapes/helpers');
var constants = require('../../../src/components/shapes/constants');

var Plotly = require('../../../lib/index');
var Lib = require('../../../src/lib');
var Plots = require('../../../src/plots/plots');
var Axes = require('../../../src/plots/cartesian/axes');

var d3SelectAll = require('../../strict-d3').selectAll;
var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');

var drag = require('../assets/drag');

var customAssertions = require('../assets/custom_assertions');
var assertElemRightTo = customAssertions.assertElemRightTo;
var assertElemTopsAligned = customAssertions.assertElemTopsAligned;
var assertElemInside = customAssertions.assertElemInside;

// Reusable vars
var shapeTypes = [{ type: 'rect' }, { type: 'circle' }, { type: 'line' }];
var resizeDirections = ['n', 's', 'w', 'e', 'nw', 'se', 'ne', 'sw'];
var resizeTypes = [
    { resizeType: 'shrink', resizeDisplayName: 'shrunken' },
    { resizeType: 'enlarge', resizeDisplayName: 'enlarged' }
];
var dxToShrinkWidth = { n: 0, s: 0, w: 10, e: -10, nw: 10, se: -10, ne: -10, sw: 10 };
var dyToShrinkHeight = { n: 10, s: -10, w: 0, e: 0, nw: 10, se: -10, ne: 10, sw: -10 };
var dxToEnlargeWidth = { n: 0, s: 0, w: -10, e: 10, nw: -10, se: 10, ne: 10, sw: -10 };
var dyToEnlargeHeight = { n: -10, s: 10, w: 0, e: 0, nw: -10, se: 10, ne: -10, sw: 10 };

// Helper functions
function getMoveLineDragElement(index) {
    index = index || 0;
    return d3SelectAll('.shapelayer g[drag-helper][data-index="' + index + '"] path').node();
}

function getResizeLineOverStartPointElement(index) {
    index = index || 0;
    return d3SelectAll(
        '.shapelayer g[drag-helper][data-index="' + index + '"] circle[data-line-point="start-point"]'
    ).node();
}

function getResizeLineOverEndPointElement(index) {
    index = index || 0;
    return d3SelectAll(
        '.shapelayer g[drag-helper][data-index="' + index + '"] circle[data-line-point="end-point"]'
    ).node();
}

describe('Test shapes defaults:', function () {
    'use strict';

    function _supply(layoutIn, layoutOut) {
        layoutOut = layoutOut || {};
        layoutOut._has = Plots._hasPlotType.bind(layoutOut);

        Shapes.supplyLayoutDefaults(layoutIn, layoutOut);

        return layoutOut.shapes;
    }

    it('should skip non-array containers', function () {
        [null, undefined, {}, 'str', 0, false, true].forEach(function (cont) {
            var msg = '- ' + JSON.stringify(cont);
            var layoutIn = { shapes: cont };
            var out = _supply(layoutIn);

            expect(layoutIn.shapes).toBe(cont, msg);
            expect(out).toEqual([], msg);
        });
    });

    it('should make non-object item visible: false', function () {
        var shapes = [null, undefined, [], 'str', 0, false, true];
        var layoutIn = { shapes: shapes };
        var out = _supply(layoutIn);

        expect(layoutIn.shapes).toEqual(shapes);

        out.forEach(function (item, i) {
            expect(item).toEqual(
                jasmine.objectContaining({
                    visible: false,
                    _index: i
                })
            );
        });
    });

    it('should provide the right defaults on all axis types', function () {
        var fullLayout = {
            xaxis: { type: 'linear', range: [0, 20], _shapeIndices: [] },
            yaxis: { type: 'log', range: [1, 5], _shapeIndices: [] },
            xaxis2: { type: 'date', range: ['2006-06-05', '2006-06-09'], _shapeIndices: [] },
            yaxis2: { type: 'category', range: [-0.5, 7.5], _shapeIndices: [] },
            _subplots: { xaxis: ['x', 'x2'], yaxis: ['y', 'y2'] }
        };

        Axes.setConvert(fullLayout.xaxis);
        Axes.setConvert(fullLayout.yaxis);
        Axes.setConvert(fullLayout.xaxis2);
        Axes.setConvert(fullLayout.yaxis2);

        var shape1In = { type: 'rect' };
        var shape2In = { type: 'circle', xref: 'x2', yref: 'y2' };

        var layoutIn = {
            shapes: [shape1In, shape2In]
        };

        _supply(layoutIn, fullLayout);

        var shape1Out = fullLayout.shapes[0];
        var shape2Out = fullLayout.shapes[1];

        // default positions are 1/4 and 3/4 of the full range of that axis
        expect(shape1Out.x0).toBe(5);
        expect(shape1Out.x1).toBe(15);

        // shapes use data values for log axes (like everyone will in V3.0)
        expect(shape1Out.y0).toBeWithin(100, 0.001);
        expect(shape1Out.y1).toBeWithin(10000, 0.001);

        // date strings also interpolate
        expect(shape2Out.x0).toBe('2006-06-06');
        expect(shape2Out.x1).toBe('2006-06-08');

        // categories must use serial numbers to get continuous values
        expect(shape2Out.y0).toBeWithin(1.5, 0.001);
        expect(shape2Out.y1).toBeWithin(5.5, 0.001);
    });

    it('should not coerce line.color and line.dash when line.width is zero', function () {
        var fullLayout = {
            xaxis: { type: 'linear', range: [0, 1], _shapeIndices: [] },
            yaxis: { type: 'log', range: [0, 1], _shapeIndices: [] },
            _subplots: { xaxis: ['x'], yaxis: ['y'] }
        };

        Axes.setConvert(fullLayout.xaxis);
        Axes.setConvert(fullLayout.yaxis);

        var layoutIn = {
            shapes: [
                {
                    type: 'line',
                    xref: 'xaxis',
                    yref: 'yaxis',
                    x0: 0,
                    x1: 1,
                    y0: 1,
                    y1: 10,
                    line: {
                        width: 0
                    }
                }
            ]
        };

        var shapes = _supply(layoutIn, fullLayout);

        expect(shapes[0].line.color).toEqual(undefined);
        expect(shapes[0].line.dash).toEqual(undefined);
    });
});

function countShapesInLowerLayer(gd) {
    return gd._fullLayout.shapes.filter(isShapeInLowerLayer).length;
}

function countShapesInUpperLayer(gd) {
    return gd._fullLayout.shapes.filter(isShapeInUpperLayer).length;
}

function countShapesInSubplots(gd) {
    return gd._fullLayout.shapes.filter(isShapeInSubplot).length;
}

function isShapeInUpperLayer(shape) {
    return shape.layer !== 'below';
}

function isShapeInLowerLayer(shape) {
    return shape.xref === 'paper' && shape.yref === 'paper' && !isShapeInUpperLayer(shape);
}

function isShapeInSubplot(shape) {
    return !isShapeInUpperLayer(shape) && !isShapeInLowerLayer(shape);
}

function countShapeLowerLayerNodes() {
    return d3SelectAll('.layer-below > .shapelayer').size();
}

function countShapeUpperLayerNodes() {
    return d3SelectAll('.layer-above > .shapelayer').size();
}

function countShapeLayerNodesInSubplots() {
    return d3SelectAll('.layer-subplot').size();
}

function countSubplots(gd) {
    return Object.keys(gd._fullLayout._plots || {}).length;
}

function countShapePathsInLowerLayer() {
    return d3SelectAll('.layer-below > .shapelayer > .shape-group > path').size();
}

function countShapePathsInUpperLayer() {
    return d3SelectAll('.layer-above > .shapelayer > .shape-group > path').size();
}

function countShapePathsInSubplots() {
    return d3SelectAll('.layer-subplot > .shapelayer > .shape-group > path').size();
}

describe('Test shapes:', function () {
    'use strict';

    var mock = require('../../image/mocks/shapes.json');
    var gd;

    beforeEach(function (done) {
        gd = createGraphDiv();

        var mockData = Lib.extendDeep([], mock.data);
        var mockLayout = Lib.extendDeep({}, mock.layout);

        Plotly.newPlot(gd, mockData, mockLayout).then(done);
    });

    afterEach(destroyGraphDiv);

    describe('*shapeLowerLayer*', function () {
        it('has one node', function () {
            expect(countShapeLowerLayerNodes()).toEqual(1);
        });

        it('has as many *path* nodes as shapes in the lower layer', function () {
            expect(countShapePathsInLowerLayer()).toEqual(countShapesInLowerLayer(gd));
        });

        it('should be able to get relayout', function (done) {
            Plotly.relayout(gd, { height: 200, width: 400 })
                .then(function () {
                    expect(countShapeLowerLayerNodes()).toEqual(1);
                    expect(countShapePathsInLowerLayer()).toEqual(countShapesInLowerLayer(gd));
                })
                .then(done, done.fail);
        });
    });

    describe('*shapeUpperLayer*', function () {
        it('has one node', function () {
            expect(countShapeUpperLayerNodes()).toEqual(1);
        });

        it('has as many *path* nodes as shapes in the upper layer', function () {
            expect(countShapePathsInUpperLayer()).toEqual(countShapesInUpperLayer(gd));
        });

        it('should be able to get relayout', function (done) {
            Plotly.relayout(gd, { height: 200, width: 400 })
                .then(function () {
                    expect(countShapeUpperLayerNodes()).toEqual(1);
                    expect(countShapePathsInUpperLayer()).toEqual(countShapesInUpperLayer(gd));
                })
                .then(done, done.fail);
        });
    });

    describe('each *subplot*', function () {
        it('has one *shapelayer*', function () {
            expect(countShapeLayerNodesInSubplots()).toEqual(countSubplots(gd));
        });

        it('has as many *path* nodes as shapes in the subplot', function () {
            expect(countShapePathsInSubplots()).toEqual(countShapesInSubplots(gd));
        });

        it('should be able to get relayout', function (done) {
            Plotly.relayout(gd, { height: 200, width: 400 })
                .then(function () {
                    expect(countShapeLayerNodesInSubplots()).toEqual(countSubplots(gd));
                    expect(countShapePathsInSubplots()).toEqual(countShapesInSubplots(gd));
                })
                .then(done, done.fail);
        });
    });

    function countShapes(gd) {
        return gd.layout.shapes ? gd.layout.shapes.length : 0;
    }

    function getLastShape(gd) {
        return gd.layout.shapes ? gd.layout.shapes[gd.layout.shapes.length - 1] : null;
    }

    Lib.seedPseudoRandom();

    function getRandomShape() {
        return {
            x0: Lib.pseudoRandom(),
            y0: Lib.pseudoRandom(),
            x1: Lib.pseudoRandom(),
            y1: Lib.pseudoRandom()
        };
    }

    describe('Plotly.relayout', function () {
        it('should be able to add a shape', function (done) {
            var pathCount = countShapePathsInUpperLayer();
            var index = countShapes(gd);
            var shape = getRandomShape();

            Plotly.relayout(gd, 'shapes[' + index + ']', shape)
                .then(function () {
                    expect(countShapePathsInUpperLayer()).toEqual(pathCount + 1);
                    expect(getLastShape(gd)).toEqual(shape);
                    expect(countShapes(gd)).toEqual(index + 1);

                    // add a shape not at the end of the array
                    return Plotly.relayout(gd, 'shapes[0]', getRandomShape());
                })
                .then(function () {
                    expect(countShapePathsInUpperLayer()).toEqual(pathCount + 2);
                    expect(getLastShape(gd)).toEqual(shape);
                    expect(countShapes(gd)).toEqual(index + 2);
                })
                .then(done, done.fail);
        });

        it('should be able to remove a shape', function (done) {
            var pathCount = countShapePathsInUpperLayer();
            var index = countShapes(gd);
            var shape = getRandomShape();

            Plotly.relayout(gd, 'shapes[' + index + ']', shape)
                .then(function () {
                    expect(countShapePathsInUpperLayer()).toEqual(pathCount + 1);
                    expect(getLastShape(gd)).toEqual(shape);
                    expect(countShapes(gd)).toEqual(index + 1);

                    return Plotly.relayout(gd, 'shapes[' + index + ']', 'remove');
                })
                .then(function () {
                    expect(countShapePathsInUpperLayer()).toEqual(pathCount);
                    expect(countShapes(gd)).toEqual(index);

                    return Plotly.relayout(gd, 'shapes[2].visible', false);
                })
                .then(function () {
                    expect(countShapePathsInUpperLayer()).toEqual(pathCount - 1);
                    expect(countShapes(gd)).toEqual(index);

                    return Plotly.relayout(gd, 'shapes[1]', null);
                })
                .then(function () {
                    expect(countShapePathsInUpperLayer()).toEqual(pathCount - 2);
                    expect(countShapes(gd)).toEqual(index - 1);
                })
                .then(done, done.fail);
        });

        it('should be able to remove all shapes', function (done) {
            Plotly.relayout(gd, { shapes: null })
                .then(function () {
                    expect(countShapePathsInUpperLayer()).toEqual(0);
                    expect(countShapePathsInLowerLayer()).toEqual(0);
                    expect(countShapePathsInSubplots()).toEqual(0);
                })
                .then(function () {
                    return Plotly.relayout(gd, { 'shapes[0]': getRandomShape() });
                })
                .then(function () {
                    expect(countShapePathsInUpperLayer()).toEqual(1);
                    expect(countShapePathsInLowerLayer()).toEqual(0);
                    expect(countShapePathsInSubplots()).toEqual(0);
                    expect(gd.layout.shapes.length).toBe(1);

                    return Plotly.relayout(gd, { 'shapes[0]': null });
                })
                .then(function () {
                    expect(countShapePathsInUpperLayer()).toEqual(0);
                    expect(countShapePathsInLowerLayer()).toEqual(0);
                    expect(countShapePathsInSubplots()).toEqual(0);
                    expect(gd.layout.shapes).toBeUndefined();
                })
                .then(done, done.fail);
        });

        it('can replace the shapes array', function (done) {
            spyOn(Lib, 'warn');

            Plotly.relayout(gd, { shapes: [getRandomShape(), getRandomShape()] })
                .then(function () {
                    expect(countShapePathsInUpperLayer()).toEqual(2);
                    expect(countShapePathsInLowerLayer()).toEqual(0);
                    expect(countShapePathsInSubplots()).toEqual(0);
                    expect(gd.layout.shapes.length).toBe(2);
                    expect(Lib.warn).not.toHaveBeenCalled();
                })
                .then(done, done.fail);
        });

        it('should be able to update a shape layer', function (done) {
            var index = countShapes(gd);
            var astr = 'shapes[' + index + ']';
            var shape = getRandomShape();
            var shapesInLowerLayer = countShapePathsInLowerLayer();
            var shapesInUpperLayer = countShapePathsInUpperLayer();

            shape.xref = 'paper';
            shape.yref = 'paper';

            Plotly.relayout(gd, astr, shape)
                .then(function () {
                    expect(countShapePathsInLowerLayer()).toEqual(shapesInLowerLayer);
                    expect(countShapePathsInUpperLayer()).toEqual(shapesInUpperLayer + 1);
                    expect(getLastShape(gd)).toEqual(shape);
                    expect(countShapes(gd)).toEqual(index + 1);
                })
                .then(function () {
                    shape.layer = 'below';
                    return Plotly.relayout(gd, astr + '.layer', shape.layer);
                })
                .then(function () {
                    expect(countShapePathsInLowerLayer()).toEqual(shapesInLowerLayer + 1);
                    expect(countShapePathsInUpperLayer()).toEqual(shapesInUpperLayer);
                    expect(getLastShape(gd)).toEqual(shape);
                    expect(countShapes(gd)).toEqual(index + 1);
                })
                .then(function () {
                    shape.layer = 'above';
                    return Plotly.relayout(gd, astr + '.layer', shape.layer);
                })
                .then(function () {
                    expect(countShapePathsInLowerLayer()).toEqual(shapesInLowerLayer);
                    expect(countShapePathsInUpperLayer()).toEqual(shapesInUpperLayer + 1);
                    expect(getLastShape(gd)).toEqual(shape);
                    expect(countShapes(gd)).toEqual(index + 1);
                })
                .then(done, done.fail);
        });
    });
});

describe('shapes axis reference changes', function () {
    'use strict';

    var gd;

    beforeEach(function (done) {
        gd = createGraphDiv();

        Plotly.newPlot(gd, [{ y: [1, 2, 3] }, { y: [1, 2, 3], yaxis: 'y2' }], {
            yaxis: { domain: [0, 0.4] },
            yaxis2: { domain: [0.6, 1] },
            shapes: [
                {
                    xref: 'x',
                    yref: 'paper',
                    type: 'rect',
                    x0: 0.8,
                    x1: 1.2,
                    y0: 0,
                    y1: 1,
                    fillcolor: '#eee',
                    layer: 'below'
                }
            ]
        }).then(done);
    });

    afterEach(destroyGraphDiv);

    function getShape(index) {
        var s = d3SelectAll('.shape-group[data-index="' + index + '"]');
        expect(s.size()).toBe(1);
        return s;
    }

    it('draws the right number of objects and updates clip-path correctly', function (done) {
        expect(getShape(0).attr('clip-path') || '').toMatch(/x\)$/);

        Plotly.relayout(gd, {
            'shapes[0].xref': 'paper',
            'shapes[0].x0': 0.2,
            'shapes[0].x1': 0.6
        })
            .then(function () {
                expect(getShape(0).attr('clip-path')).toBe(null);

                return Plotly.relayout(gd, {
                    'shapes[0].yref': 'y2',
                    'shapes[0].y0': 1.8,
                    'shapes[0].y1': 2.2
                });
            })
            .then(function () {
                expect(getShape(0).attr('clip-path') || '').toMatch(/^[^x]+y2\)$/);

                return Plotly.relayout(gd, {
                    'shapes[0].xref': 'x',
                    'shapes[0].x0': 1.5,
                    'shapes[0].x1': 20
                });
            })
            .then(function () {
                expect(getShape(0).attr('clip-path') || '').toMatch(/xy2\)$/);
            })
            .then(done, done.fail);
    });
});

describe('shapes edge cases', function () {
    'use strict';

    var gd;

    beforeEach(function () {
        gd = createGraphDiv();
    });

    afterEach(destroyGraphDiv);

    it('falls back on shapeLowerLayer for below missing subplots', function (done) {
        Plotly.newPlot(
            gd,
            [
                { x: [1, 3], y: [1, 3] },
                { x: [1, 3], y: [1, 3], xaxis: 'x2', yaxis: 'y2' }
            ],
            {
                xaxis: { domain: [0, 0.5] },
                yaxis: { domain: [0, 0.5] },
                xaxis2: { domain: [0.5, 1], anchor: 'y2' },
                yaxis2: { domain: [0.5, 1], anchor: 'x2' },
                shapes: [
                    {
                        x0: 1,
                        x1: 2,
                        y0: 1,
                        y1: 2,
                        type: 'circle',
                        layer: 'below',
                        xref: 'x',
                        yref: 'y2'
                    },
                    {
                        x0: 1,
                        x1: 2,
                        y0: 1,
                        y1: 2,
                        type: 'circle',
                        layer: 'below',
                        xref: 'x2',
                        yref: 'y'
                    }
                ]
            }
        )
            .then(function () {
                expect(countShapePathsInLowerLayer()).toBe(2);
                expect(countShapePathsInUpperLayer()).toBe(0);
                expect(countShapePathsInSubplots()).toBe(0);
            })
            .then(done, done.fail);
    });
});

describe('shapes autosize', function () {
    var gd;

    afterEach(destroyGraphDiv);

    function assertRanges(msg, x, y) {
        var fullLayout = gd._fullLayout;
        var PREC = 1;
        expect(fullLayout.xaxis.range).toBeCloseToArray(x, PREC, msg + ' - xaxis');
        expect(fullLayout.yaxis.range).toBeCloseToArray(y, PREC, msg + ' - yaxis');
    }

    it('should adapt to relayout calls', function (done) {
        gd = createGraphDiv();

        var mock = {
            data: [{}],
            layout: {
                shapes: [
                    {
                        type: 'line',
                        x0: 0,
                        y0: 0,
                        x1: 1,
                        y1: 1
                    },
                    {
                        type: 'line',
                        x0: 0,
                        y0: 0,
                        x1: 2,
                        y1: 2
                    }
                ]
            }
        };

        Plotly.newPlot(gd, mock)
            .then(function () {
                assertRanges('base', [0, 2], [0, 2]);
                return Plotly.relayout(gd, { 'shapes[1].visible': false });
            })
            .then(function () {
                assertRanges('shapes[1] not visible', [0, 1], [0, 1]);

                return Plotly.relayout(gd, { 'shapes[1].visible': true });
            })
            .then(function () {
                assertRanges('back to base', [0, 2], [0, 2]);

                return Plotly.relayout(gd, { 'shapes[0].x1': 3 });
            })
            .then(function () {
                assertRanges('stretched shapes[0]', [0, 3], [0, 2]);
            })
            .then(done, done.fail);
    });

    it('should propagate axis autorange changes when axis ranges are set', function (done) {
        gd = createGraphDiv();

        Plotly.newPlot(gd, [{ y: [1, 2] }], {
            xaxis: { range: [0, 2] },
            yaxis: { range: [0, 2] },
            shapes: [
                {
                    x0: 2,
                    y0: 2,
                    x1: 3,
                    y1: 3
                }
            ]
        })
            .then(function () {
                assertRanges('set rng / narrow shape', [0, 2], [0, 2]);
                return Plotly.relayout(gd, 'shapes[0].x1', 10);
            })
            .then(function () {
                assertRanges('set rng / large shape', [0, 2], [0, 2]);
                return Plotly.relayout(gd, {
                    'xaxis.autorange': true,
                    'yaxis.autorange': true
                });
            })
            .then(function () {
                assertRanges('auto rng / large shape', [-0.61, 10], [0.86, 3]);
                return Plotly.relayout(gd, 'shapes[0].x1', 3);
            })
            .then(function () {
                assertRanges('auto rng / small shape', [-0.18, 3], [0.86, 3]);
            })
            .then(done, done.fail);
    });
});

describe('Test shapes: a plot with shapes and an overlaid axis', function () {
    'use strict';

    var gd, data, layout;

    beforeEach(function () {
        gd = createGraphDiv();

        data = [
            {
                y: [1934.5, 1932.3, 1930.3],
                x: ['1947-01-01', '1947-04-01', '1948-07-01'],
                type: 'scatter'
            }
        ];

        layout = {
            yaxis: {
                type: 'linear'
            },
            xaxis: {
                type: 'date'
            },
            yaxis2: {
                side: 'right',
                overlaying: 'y'
            },
            shapes: [
                {
                    fillcolor: '#ccc',
                    type: 'rect',
                    x0: '1947-01-01',
                    x1: '1947-04-01',
                    xref: 'x',
                    y0: 0,
                    y1: 1,
                    yref: 'paper',
                    layer: 'below'
                },
                {
                    type: 'path',
                    xref: 'x',
                    yref: 'y2',
                    path: 'M1947-01-01_12:00,2V4H1947-03-01Z'
                },
                {
                    type: 'rect',
                    xref: 'x',
                    yref: 'y2',
                    x0: '1947-02-01',
                    x1: '1947-03-01',
                    y0: 3,
                    y1: 5,
                    layer: 'below'
                },
                {
                    type: 'circle',
                    xref: 'x',
                    yref: 'y',
                    x0: '1947-01-15',
                    x1: '1947-02-15',
                    y0: 1931,
                    y1: 1934
                }
            ]
        };
    });

    afterEach(destroyGraphDiv);

    it('should not throw an exception', function (done) {
        Plotly.newPlot(gd, data, layout).then(done, done.fail);
    });
});

function getFirstShapeNode() {
    return d3SelectAll('.shapelayer .shape-group path').node();
}

function assertShapeSize(shapeNode, w, h) {
    var bBox = shapeNode.getBoundingClientRect();
    expect(bBox.width).toBe(w);
    expect(bBox.height).toBe(h);
}

function assertShapeFullyVisible(shapeElem) {
    var gridLayer = d3SelectAll('.gridlayer').node();
    assertElemInside(shapeElem, gridLayer, 'shape element fully visible');
}

describe('A path shape sized relative to data', function () {
    'use strict';

    var gd, data, layout;

    beforeEach(function () {
        gd = createGraphDiv();
        data = [
            {
                x: [1, 5],
                y: [1, 5],
                type: 'scatter'
            }
        ];
        layout = {
            title: { text: 'Path shape sized relative to data' },
            width: 400,
            height: 400,
            shapes: [
                {
                    type: 'path',
                    xref: 'x',
                    yref: 'y',
                    xsizemode: 'data',
                    ysizemode: 'data',
                    path: 'M10,0 L2,10 L1,0 Z',

                    // Hint: set those too intentionally
                    xanchor: '3',
                    yanchor: '0',
                    x0: 1,
                    x1: 3,
                    y0: 1,
                    y1: 3
                }
            ]
        };
    });

    afterEach(destroyGraphDiv);

    it('is expanding an auto-ranging axes', function () {
        Plotly.newPlot(gd, data, layout);

        assertShapeFullyVisible(getFirstShapeNode());
    });
});

describe('A fixed size path shape', function () {
    'use strict';

    var gd, data, layout;

    beforeEach(function () {
        gd = createGraphDiv();
        data = [
            {
                x: [1, 5],
                y: [1, 5],
                type: 'scatter'
            }
        ];
        layout = {
            title: { text: 'Fixed size path shape' },
            width: 400,
            height: 400,
            shapes: [
                {
                    type: 'path',
                    xref: 'x',
                    yref: 'y',
                    xsizemode: 'pixel',
                    ysizemode: 'pixel',
                    path: 'M0,0 L30,0 L15,20 Z',
                    xanchor: '3',
                    yanchor: '0',

                    // Hint: set those too intentionally
                    x0: 1,
                    x1: 3,
                    y0: 1,
                    y1: 3
                }
            ]
        };
    });

    afterEach(destroyGraphDiv);

    it('is defined in pixel', function () {
        Plotly.newPlot(gd, data, layout);

        assertShapeSize(getFirstShapeNode(), 30, 20);
    });

    it('is expanding auto-ranging axes', function () {
        layout.shapes[0].xanchor = 10;
        layout.shapes[0].yanchor = 10;

        Plotly.newPlot(gd, data, layout);

        assertShapeFullyVisible(getFirstShapeNode());
    });

    it('is being rendered correctly when linked to a date axis', function () {
        data = [
            {
                x: ['2018-01-01 00:00:00', '2018-02-01 00:00:00', '2018-03-01 00:00:00', '2018-04-01 00:00:00'],
                y: [3, 4, 2, 5],
                type: 'scatter'
            }
        ];
        layout.shapes[0].xanchor = '2018-07-01 00:00:00';
        layout.shapes[0].yanchor = 10;

        Plotly.newPlot(gd, data, layout);

        var shapeNode = getFirstShapeNode();
        assertShapeFullyVisible(shapeNode);
        assertShapeSize(shapeNode, 30, 20);
    });

    it('keeps its dimensions when plot is being resized', function (done) {
        Plotly.newPlot(gd, data, layout);

        assertShapeSize(getFirstShapeNode(), 30, 20);

        Plotly.relayout(gd, { height: 200, width: 600 })
            .then(function () {
                assertShapeSize(getFirstShapeNode(), 30, 20);
            })
            .then(done, done.fail);
    });

    it('is draggable', function (done) {
        Plotly.newPlot(gd, data, layout, { editable: true }).then(function () {
            drag({ node: getFirstShapeNode(), dpos: [50, 50] })
                .then(function () {
                    assertShapeSize(getFirstShapeNode(), 30, 20);
                })
                .then(done, done.fail);
        });
    });

    it(
        'being sized relative to data horizontally is getting narrower ' + 'when being dragged to expand the x-axis',
        function (done) {
            layout.shapes[0].xsizemode = 'data';
            layout.shapes[0].path = 'M0,0 L2,0 L1,20 Z';

            Plotly.newPlot(gd, data, layout, { editable: true }).then(function () {
                var shapeNodeBeforeDrag = getFirstShapeNode();
                var widthBeforeDrag = shapeNodeBeforeDrag.getBoundingClientRect().width;

                drag({ node: shapeNodeBeforeDrag, dpos: [300, 50] })
                    .then(function () {
                        var shapeNodeAfterDrag = getFirstShapeNode();
                        var bbox = shapeNodeAfterDrag.getBoundingClientRect();
                        expect(bbox.height).toBe(20);
                        expect(bbox.width).toBeLessThan(widthBeforeDrag);
                        assertShapeFullyVisible(shapeNodeAfterDrag);
                    })
                    .then(done, done.fail);
            });
        }
    );

    it(
        'being sized relative to data vertically is getting lower ' + 'when being dragged to expand the y-axis',
        function (done) {
            layout.shapes[0].ysizemode = 'data';
            layout.shapes[0].path = 'M0,0 L30,0 L15,2 Z';

            Plotly.newPlot(gd, data, layout, { editable: true }).then(function () {
                var shapeNodeBeforeDrag = getFirstShapeNode();
                var heightBeforeDrag = shapeNodeBeforeDrag.getBoundingClientRect().height;

                drag({ node: shapeNodeBeforeDrag, dpos: [50, 300] })
                    .then(function () {
                        var shapeNodeAfterDrag = getFirstShapeNode();
                        var bbox = shapeNodeAfterDrag.getBoundingClientRect();
                        expect(bbox.width).toBe(30);
                        expect(bbox.height).toBeLessThan(heightBeforeDrag);
                        assertShapeFullyVisible(shapeNodeAfterDrag);
                    })
                    .then(done, done.fail);
            });
        }
    );
});

describe('A fixed size shape', function () {
    'use strict';

    var gd, data, layout;

    beforeEach(function () {
        gd = createGraphDiv();
        data = [
            {
                x: [1, 5],
                y: [1, 5],
                type: 'scatter'
            }
        ];
        layout = {
            title: { text: 'Fixed size shape' },
            width: 400,
            height: 400,
            shapes: [
                {
                    type: 'rect',
                    xref: 'x',
                    yref: 'y',
                    xsizemode: 'pixel',
                    ysizemode: 'pixel',
                    xanchor: '3',
                    yanchor: '0',
                    x0: 3,
                    x1: 28,
                    y0: 0,
                    y1: -25
                }
            ]
        };
    });

    afterEach(destroyGraphDiv);

    it('can be positioned relative to data', function () {
        Plotly.newPlot(gd, data, layout);

        var shapeNode = getFirstShapeNode();
        assertShapeSize(shapeNode, 25, 25);

        // Check position relative to data with zero line and grid line as a reference
        var xAxisLine = d3SelectAll('.zerolinelayer .yzl').node();
        assertElemTopsAligned(shapeNode, xAxisLine, 'Top edges of shape and x-axis zero line aligned');
        var gridLine = d3SelectAll('.gridlayer .xgrid:nth-child(3)').node();
        assertElemRightTo(shapeNode, gridLine, 'Shape right to third grid line');
    });

    it('can be positioned relative to the plotting area', function () {
        layout.shapes[0].xref = 'paper';
        layout.shapes[0].yref = 'paper';
        layout.shapes[0].xanchor = '1';
        layout.shapes[0].yanchor = '1';
        Plotly.newPlot(gd, data, layout);

        var shapeNode = getFirstShapeNode();
        assertShapeSize(shapeNode, 25, 25);
        assertElemRightTo(shapeNode, d3SelectAll('.cartesianlayer').node(), 'Shape right to plotting area');
    });

    it('can be sized by pixel horizontally and relative to data vertically', function () {
        layout.shapes[0].ysizemode = 'data';
        layout.shapes[0].y0 = 1;
        layout.shapes[0].y1 = 5;
        Plotly.newPlot(gd, data, layout);

        var shapeNode = getFirstShapeNode();
        var bBox = shapeNode.getBoundingClientRect();
        expect(bBox.width).toBeLessThan(bBox.height);
        expect(bBox.width).toBe(25);
    });

    it('can be sized relative to data vertically and by pixel horizontally', function () {
        layout.shapes[0].xsizemode = 'data';
        layout.shapes[0].x0 = 1;
        layout.shapes[0].x1 = 5;
        Plotly.newPlot(gd, data, layout);

        var shapeNode = getFirstShapeNode();
        var bBox = shapeNode.getBoundingClientRect();
        expect(bBox.height).toBeLessThan(bBox.width);
        expect(bBox.height).toBe(25);
    });

    it('is being rendered correctly when linked to a date axis', function () {
        data = [
            {
                x: ['2018-01-01 00:00:00', '2018-02-01 00:00:00', '2018-03-01 00:00:00', '2018-04-01 00:00:00'],
                y: [3, 4, 2, 5],
                type: 'scatter'
            }
        ];
        layout.shapes[0].xanchor = '2018-07-01 00:00:00';
        layout.shapes[0].yanchor = 10;

        Plotly.newPlot(gd, data, layout);

        var shapeNode = getFirstShapeNode();
        assertShapeFullyVisible(shapeNode);
        assertShapeSize(shapeNode, 25, 25);
    });

    it('keeps its dimensions when plot is being resized', function (done) {
        layout.shapes[0].yanchor = 3; // Ensure visible for debugging
        Plotly.newPlot(gd, data, layout);

        var shapeNode = getFirstShapeNode();
        assertShapeSize(shapeNode, 25, 25);

        Plotly.relayout(gd, { height: 200, width: 600 })
            .then(function () {
                var reRenderedShapeNode = getFirstShapeNode();
                assertShapeSize(reRenderedShapeNode, 25, 25);
            })
            .then(done, done.fail);
    });

    it('is draggable', function (done) {
        Plotly.newPlot(gd, data, layout, { editable: true }).then(function () {
            drag({ node: getFirstShapeNode(), dpos: [50, 50] })
                .then(function () {
                    assertShapeSize(getFirstShapeNode(), 25, 25);
                })
                .then(done, done.fail);
        });
    });

    it(
        'being sized relative to data horizontally is getting narrower ' + 'when being dragged to expand the x-axis',
        function (done) {
            layout.shapes[0].xsizemode = 'data';
            layout.shapes[0].x0 = 1;
            layout.shapes[0].x1 = 2;

            Plotly.newPlot(gd, data, layout, { editable: true }).then(function () {
                var shapeNodeBeforeDrag = getFirstShapeNode();
                var widthBeforeDrag = shapeNodeBeforeDrag.getBoundingClientRect().width;

                drag({ node: shapeNodeBeforeDrag, dpos: [300, 50] })
                    .then(function () {
                        var shapeNodeAfterDrag = getFirstShapeNode();
                        var bbox = shapeNodeAfterDrag.getBoundingClientRect();
                        expect(bbox.height).toBe(25);
                        expect(bbox.width).toBeLessThan(widthBeforeDrag);
                        assertShapeFullyVisible(shapeNodeAfterDrag);
                    })
                    .then(done, done.fail);
            });
        }
    );

    it(
        'being sized relative to data vertically is getting lower ' + 'when being dragged to expand the y-axis',
        function (done) {
            layout.shapes[0].ysizemode = 'data';
            layout.shapes[0].y0 = 1;
            layout.shapes[0].y1 = 2;

            Plotly.newPlot(gd, data, layout, { editable: true }).then(function () {
                var shapeNodeBeforeDrag = getFirstShapeNode();
                var heightBeforeDrag = shapeNodeBeforeDrag.getBoundingClientRect().height;

                drag({ node: shapeNodeBeforeDrag, dpos: [50, 300] })
                    .then(function () {
                        var shapeNodeAfterDrag = getFirstShapeNode();
                        var bbox = shapeNodeAfterDrag.getBoundingClientRect();
                        expect(bbox.width).toBe(25);
                        expect(bbox.height).toBeLessThan(heightBeforeDrag);
                        assertShapeFullyVisible(shapeNodeAfterDrag);
                    })
                    .then(done, done.fail);
            });
        }
    );

    // Helper to combine two arrays of objects
    function combinations(arr1, arr2) {
        var combinations = [];
        arr1.forEach(function (elemArr1) {
            arr2.forEach(function (elemArr2) {
                combinations.push(Lib.extendFlat({}, elemArr1, elemArr2));
            });
        });
        return combinations;
    }

    // Only rect and circle because (i) path isn't yet resizable
    // and (ii) line has a different resize behavior.
    var shapeAndResizeTypes = combinations([{ type: 'rect' }, { type: 'circle' }], resizeTypes);
    shapeAndResizeTypes.forEach(function (testCase) {
        describe('of type ' + testCase.type + ' can be ' + testCase.resizeDisplayName, function () {
            resizeDirections.forEach(function (direction) {
                it('over direction ' + direction, function (done) {
                    layout.shapes[0].type = testCase.type;

                    Plotly.newPlot(gd, data, layout, { editable: true }).then(function () {
                        var shapeNodeBeforeDrag = getFirstShapeNode();
                        var bBoxBeforeDrag = shapeNodeBeforeDrag.getBoundingClientRect();

                        var shallShrink = testCase.resizeType === 'shrink';
                        var dx = shallShrink ? dxToShrinkWidth[direction] : dxToEnlargeWidth[direction];
                        var dy = shallShrink ? dyToShrinkHeight[direction] : dyToEnlargeHeight[direction];

                        drag({ node: shapeNodeBeforeDrag, dpos: [dx, dy], edge: direction })
                            .then(function () {
                                var shapeNodeAfterDrag = getFirstShapeNode();
                                var bBoxAfterDrag = shapeNodeAfterDrag.getBoundingClientRect();
                                var resizeFactor = shallShrink ? -1 : 1;
                                expect(bBoxAfterDrag.height).toBeCloseTo(
                                    bBoxBeforeDrag.height + resizeFactor * Math.abs(dy)
                                );
                                expect(bBoxAfterDrag.width).toBeCloseTo(
                                    bBoxBeforeDrag.width + resizeFactor * Math.abs(dx)
                                );
                                assertShapeFullyVisible(shapeNodeAfterDrag);
                            })
                            .then(done, done.fail);
                    });
                });
            });
        });
    });

    describe('of type line', function () {
        beforeEach(function () {
            layout.shapes[0].type = 'line';
            layout.shapes[0].yanchor = 3;
        });

        it('can be moved by dragging the middle', function (done) {
            Plotly.newPlot(gd, data, layout, { editable: true }).then(function () {
                var shapeNodeBeforeDrag = getFirstShapeNode();
                var bBoxBeforeDrag = shapeNodeBeforeDrag.getBoundingClientRect();

                var dragSensitiveElement = getMoveLineDragElement(0);
                drag({ node: dragSensitiveElement, dpos: [10, -10] })
                    .then(function () {
                        var shapeNodeAfterDrag = getFirstShapeNode();
                        var bBoxAfterDrag = shapeNodeAfterDrag.getBoundingClientRect();

                        assertShapeSize(shapeNodeAfterDrag, 25, 25);
                        expect(bBoxAfterDrag.left).toBe(bBoxBeforeDrag.left + 10);
                        expect(bBoxAfterDrag.top).toBe(bBoxBeforeDrag.top - 10);
                    })
                    .then(done, done.fail);
            });
        });

        it('can be resized by dragging the start point', function (done) {
            Plotly.newPlot(gd, data, layout, { editable: true }).then(function () {
                var shapeNodeBeforeDrag = getFirstShapeNode();
                var bBoxBeforeDrag = shapeNodeBeforeDrag.getBoundingClientRect();

                var dragSensitiveElement = getResizeLineOverStartPointElement();
                drag({ node: dragSensitiveElement, dpos: [50, -10] })
                    .then(function () {
                        var shapeNodeAfterDrag = getFirstShapeNode();
                        var bBoxAfterDrag = shapeNodeAfterDrag.getBoundingClientRect();

                        assertShapeSize(shapeNodeAfterDrag, 25, 35);
                        expect(bBoxAfterDrag.top).toBe(bBoxBeforeDrag.top - 10, 'top');
                        expect(bBoxAfterDrag.right).toBe(bBoxBeforeDrag.right + 25, 'right');
                        expect(bBoxAfterDrag.bottom).toBe(bBoxBeforeDrag.bottom, 'bottom');
                        expect(bBoxAfterDrag.left).toBe(bBoxBeforeDrag.left + 25, 'left');
                    })
                    .then(done, done.fail);
            });
        });

        it('can be resized by dragging the end point', function (done) {
            Plotly.newPlot(gd, data, layout, { editable: true }).then(function () {
                var shapeNodeBeforeDrag = getFirstShapeNode();
                var bBoxBeforeDrag = shapeNodeBeforeDrag.getBoundingClientRect();

                var dragSensitiveElement = getResizeLineOverEndPointElement();
                drag({ node: dragSensitiveElement, dpos: [50, -10] })
                    .then(function () {
                        var shapeNodeAfterDrag = getFirstShapeNode();
                        var bBoxAfterDrag = shapeNodeAfterDrag.getBoundingClientRect();

                        assertShapeSize(shapeNodeAfterDrag, 75, 15);
                        expect(bBoxAfterDrag.top).toBe(bBoxBeforeDrag.top, 'top');
                        expect(bBoxAfterDrag.right).toBe(bBoxBeforeDrag.right + 50, 'right');
                        expect(bBoxAfterDrag.bottom).toBe(bBoxBeforeDrag.bottom - 10, 'bottom');
                        expect(bBoxAfterDrag.left).toBe(bBoxBeforeDrag.left, 'left');
                    })
                    .then(done, done.fail);
            });
        });
    });

    describe('is expanding an auto-ranging x-axis', function () {
        var sizeVariants = [
            { x0: 5, x1: 25 },
            { x0: 5, x1: -25 },
            { x0: -5, x1: 25 },
            { x0: -5, x1: -25 }
        ];
        var shapeVariants = combinations(shapeTypes, sizeVariants);

        describe('to the left', function () {
            shapeVariants.forEach(function (testCase) {
                it(
                    'and is fully visible when being a ' +
                        testCase.type +
                        ' with x0,x1=[' +
                        testCase.x0 +
                        ',' +
                        testCase.x1 +
                        ']',
                    function () {
                        layout.shapes[0].type = testCase.type;
                        layout.shapes[0].xanchor = -1;
                        layout.shapes[0].x0 = testCase.x0;
                        layout.shapes[0].x1 = testCase.x1;
                        Plotly.newPlot(gd, data, layout);

                        expect(gd.layout.xaxis.range[0]).toBeLessThanOrEqual(-1);
                        assertShapeFullyVisible(getFirstShapeNode());
                    }
                );
            });
        });

        describe('to the right', function () {
            shapeVariants.forEach(function (testCase) {
                it(
                    'and is fully visible when being a ' +
                        testCase.type +
                        ' with x0,x1=[' +
                        testCase.x0 +
                        ',' +
                        testCase.x1 +
                        ']',
                    function () {
                        layout.shapes[0].type = testCase.type;
                        layout.shapes[0].xanchor = 10;
                        layout.shapes[0].x0 = testCase.x0;
                        layout.shapes[0].x1 = testCase.x1;
                        Plotly.newPlot(gd, data, layout);

                        expect(gd.layout.xaxis.range[1]).toBeGreaterThanOrEqual(10);
                        assertShapeFullyVisible(getFirstShapeNode());
                    }
                );
            });
        });
    });

    describe('is expanding an auto-ranging y-axis', function () {
        var sizeVariants = [
            { y0: 5, y1: 25 },
            { y0: 5, y1: -25 },
            { y0: -5, y1: 25 },
            { y0: -5, y1: -25 }
        ];
        var shapeVariants = combinations(shapeTypes, sizeVariants);

        describe('to the bottom', function () {
            shapeVariants.forEach(function (testCase) {
                it(
                    'and is fully visible when being a ' +
                        testCase.type +
                        ' with y0,y1=[' +
                        testCase.y0 +
                        ',' +
                        testCase.y1 +
                        ']',
                    function () {
                        layout.shapes[0].type = testCase.type;
                        layout.shapes[0].yanchor = -1;
                        layout.shapes[0].y0 = testCase.y0;
                        layout.shapes[0].y1 = testCase.y1;
                        Plotly.newPlot(gd, data, layout);

                        expect(gd.layout.yaxis.range[0]).toBeLessThanOrEqual(-1);
                        assertShapeFullyVisible(getFirstShapeNode());
                    }
                );
            });
        });

        describe('to the top', function () {
            shapeVariants.forEach(function (testCase) {
                it(
                    'and is fully visible when being a ' +
                        testCase.type +
                        ' with y0,y1=[' +
                        testCase.y0 +
                        ',' +
                        testCase.y1 +
                        ']',
                    function () {
                        layout.shapes[0].type = testCase.type;
                        layout.shapes[0].yanchor = 10;
                        layout.shapes[0].y0 = testCase.y0;
                        layout.shapes[0].y1 = testCase.y1;
                        Plotly.newPlot(gd, data, layout);

                        expect(gd.layout.yaxis.range[1]).toBeGreaterThanOrEqual(10);
                        assertShapeFullyVisible(getFirstShapeNode());
                    }
                );
            });
        });
    });
});

describe('Test shapes', function () {
    'use strict';

    var gd, data, layout, config;

    beforeEach(function () {
        gd = createGraphDiv();
        data = [{}];
        layout = {};
        config = {
            editable: true,
            displayModeBar: false
        };
    });

    afterEach(destroyGraphDiv);

    var testCases = [
        // xref: 'paper', yref: 'paper'
        {
            title: { text: 'linked to paper' }
        },

        // xaxis.type: 'linear', yaxis.type: 'log'
        {
            title: { text: 'linked to linear and log axes' },
            xaxis: { type: 'linear', range: [0, 10] },
            yaxis: { type: 'log', range: [Math.log10(1), Math.log10(1000)] }
        },

        // xaxis.type: 'date', yaxis.type: 'category'
        {
            title: { text: 'linked to date and category axes' },
            xaxis: {
                type: 'date',
                range: ['2000-01-01', '2000-02-02']
            },
            yaxis: { type: 'category', range: ['a', 'b'] }
        }
    ];

    testCases.forEach(function (testCase) {
        it('' + testCase.title + ' should be draggable', function (done) {
            setupLayout(testCase, [{ type: 'line' }, { type: 'rect' }, { type: 'circle' }, { type: 'path' }]);
            testDragEachShape(done);
        });
    });

    testCases.forEach(function (testCase) {
        resizeDirections.forEach(function (direction) {
            var testTitle = testCase.title + ' should be resizeable over direction ' + direction;
            it('' + testTitle, function (done) {
                // Exclude line because it has a different resize behavior
                setupLayout(testCase, [{ type: 'rect' }, { type: 'circle' }, { type: 'path' }]);
                testResizeEachShape(direction, done);
            });
        });
    });

    testCases.forEach(function (testCase) {
        ['start', 'end'].forEach(function (linePoint) {
            var testTitle =
                'Line shape ' + testCase.title + ' should be resizable by dragging the ' + linePoint + ' point';
            it('' + testTitle, function (done) {
                setupLayout(testCase, [{ type: 'line' }]);
                testLineResize(linePoint, done);
            });
        });
    });

    function setupLayout(testCase, layoutShapes) {
        Lib.extendDeep(layout, testCase);

        var xrange = testCase.xaxis ? testCase.xaxis.range : [0.25, 0.75];
        var yrange = testCase.yaxis ? testCase.yaxis.range : [0.25, 0.75];
        var xref = testCase.xaxis ? 'x' : 'paper';
        var yref = testCase.yaxis ? 'y' : 'paper';
        var x0 = xrange[0];
        var x1 = xrange[1];
        var y0 = yrange[0];
        var y1 = yrange[1];

        if (testCase.xaxis && testCase.xaxis.type === 'log') {
            x0 = Math.pow(10, x0);
            x1 = Math.pow(10, x1);
        }

        if (testCase.yaxis && testCase.yaxis.type === 'log') {
            y0 = Math.pow(10, y0);
            y1 = Math.pow(10, y1);
        }

        if (testCase.xaxis && testCase.xaxis.type === 'category') {
            x0 = 0;
            x1 = 1;
        }

        if (testCase.yaxis && testCase.yaxis.type === 'category') {
            y0 = 0;
            y1 = 1;
        }

        var x0y0 = x0 + ',' + y0;
        var x1y1 = x1 + ',' + y1;
        var x1y0 = x1 + ',' + y0;

        layoutShapes.forEach(function (s) {
            s.xref = xref;
            s.yref = yref;

            if (s.type === 'path') {
                s.path = 'M' + x0y0 + 'L' + x1y1 + 'L' + x1y0 + 'Z';
            } else {
                s.x0 = x0;
                s.x1 = x1;
                s.y0 = y0;
                s.y1 = y1;
            }
        });

        layout.shapes = layoutShapes;
    }

    function testDragEachShape(done) {
        var promise = Plotly.newPlot(gd, data, layout, config);

        var layoutShapes = gd.layout.shapes;

        expect(layoutShapes.length).toBe(4); // line, rect, circle and path

        layoutShapes.forEach(function (layoutShape, index) {
            var dx = 100;
            var dy = 100;
            promise = promise.then(function () {
                var node = layoutShape.type === 'line' ? getMoveLineDragElement(index) : getShapeNode(index);
                expect(node).not.toBe(null);

                return layoutShape.path
                    ? testPathDrag(dx, dy, layoutShape, node)
                    : testShapeDrag(dx, dy, layoutShape, node);
            });
        });

        return promise.then(done);
    }

    function testResizeEachShape(direction, done) {
        var promise = Plotly.newPlot(gd, data, layout, config);

        var layoutShapes = gd.layout.shapes;

        // Only rect, circle and path.
        // Hint: line has different resize behavior.
        expect(layoutShapes.length).toBe(3);

        layoutShapes.forEach(function (layoutShape, index) {
            if (layoutShape.path) return;

            var dx = dxToShrinkWidth[direction];
            var dy = dyToShrinkHeight[direction];

            promise = promise.then(function () {
                var node = getShapeNode(index);
                expect(node).not.toBe(null);

                return testShapeResize(direction, dx, dy, layoutShape, node);
            });

            promise = promise.then(function () {
                var node = getShapeNode(index);
                expect(node).not.toBe(null);

                return testShapeResize(direction, -dx, -dy, layoutShape, node);
            });
        });

        return promise.then(done);
    }

    function getShapeNode(index) {
        return d3SelectAll('.shapelayer .shape-group path')
            .filter(function () {
                return +this.getAttribute('data-index') === index;
            })
            .node();
    }

    function testShapeDrag(dx, dy, layoutShape, node) {
        var xa = Axes.getFromId(gd, layoutShape.xref);
        var ya = Axes.getFromId(gd, layoutShape.yref);
        var x2p = function (v, shift) {
            var dataToPixel = helpers.getDataToPixel(gd, xa, shift);
            return dataToPixel(v);
        };
        var y2p = function (v, shift) {
            var dataToPixel = helpers.getDataToPixel(gd, ya, shift, true);
            return dataToPixel(v);
        };

        var initialCoordinates = getShapeCoordinates(layoutShape, x2p, y2p);

        return drag({ node: node, dpos: [dx, dy] }).then(function () {
            var finalCoordinates = getShapeCoordinates(layoutShape, x2p, y2p);

            expect(finalCoordinates.x0 - initialCoordinates.x0).toBeCloseTo(dx);
            expect(finalCoordinates.x1 - initialCoordinates.x1).toBeCloseTo(dx);
            expect(finalCoordinates.y0 - initialCoordinates.y0).toBeCloseTo(dy);
            expect(finalCoordinates.y1 - initialCoordinates.y1).toBeCloseTo(dy);
        });
    }

    function getShapeCoordinates(layoutShape, x2p, y2p) {
        return {
            x0: x2p(layoutShape.x0, layoutShape.x0shift),
            x1: x2p(layoutShape.x1, layoutShape.x1shift),
            y0: y2p(layoutShape.y0, layoutShape.y0shift),
            y1: y2p(layoutShape.y1, layoutShape.y1shift)
        };
    }

    function testPathDrag(dx, dy, layoutShape, node) {
        var xa = Axes.getFromId(gd, layoutShape.xref);
        var ya = Axes.getFromId(gd, layoutShape.yref);
        var x2p = helpers.getDataToPixel(gd, xa);
        var y2p = helpers.getDataToPixel(gd, ya, undefined, true);

        var initialPath = layoutShape.path;
        var initialCoordinates = getPathCoordinates(initialPath, x2p, y2p);

        expect(initialCoordinates.length).toBe(6);

        return drag({ node: node, dpos: [dx, dy] }).then(function () {
            var finalPath = layoutShape.path;
            var finalCoordinates = getPathCoordinates(finalPath, x2p, y2p);

            expect(finalCoordinates.length).toBe(initialCoordinates.length);

            for (var i = 0; i < initialCoordinates.length; i++) {
                var initialCoordinate = initialCoordinates[i];
                var finalCoordinate = finalCoordinates[i];

                if (initialCoordinate.x) {
                    expect(finalCoordinate.x - initialCoordinate.x).toBeCloseTo(dx);
                } else {
                    expect(finalCoordinate.y - initialCoordinate.y).toBeCloseTo(dy);
                }
            }
        });
    }

    function testShapeResize(direction, dx, dy, layoutShape, node) {
        var xa = Axes.getFromId(gd, layoutShape.xref);
        var ya = Axes.getFromId(gd, layoutShape.yref);
        var x2p = function (v, shift) {
            var dataToPixel = helpers.getDataToPixel(gd, xa, shift, false);
            return dataToPixel(v);
        };
        var y2p = function (v, shift) {
            var dataToPixel = helpers.getDataToPixel(gd, ya, shift, true);
            return dataToPixel(v);
        };

        var initialCoordinates = getShapeCoordinates(layoutShape, x2p, y2p);

        return drag({ node: node, dpos: [dx, dy], edge: direction }).then(function () {
            var finalCoordinates = getShapeCoordinates(layoutShape, x2p, y2p);

            var keyN, keyS, keyW, keyE;
            if (initialCoordinates.y0 < initialCoordinates.y1) {
                keyN = 'y0';
                keyS = 'y1';
            } else {
                keyN = 'y1';
                keyS = 'y0';
            }
            if (initialCoordinates.x0 < initialCoordinates.x1) {
                keyW = 'x0';
                keyE = 'x1';
            } else {
                keyW = 'x1';
                keyE = 'x0';
            }

            if (~direction.indexOf('n')) {
                expect(finalCoordinates[keyN] - initialCoordinates[keyN]).toBeCloseTo(dy);
            } else if (~direction.indexOf('s')) {
                expect(finalCoordinates[keyS] - initialCoordinates[keyS]).toBeCloseTo(dy);
            }

            if (~direction.indexOf('w')) {
                expect(finalCoordinates[keyW] - initialCoordinates[keyW]).toBeCloseTo(dx);
            } else if (~direction.indexOf('e')) {
                expect(finalCoordinates[keyE] - initialCoordinates[keyE]).toBeCloseTo(dx);
            }
        });
    }

    function testLineResize(pointToMove, done) {
        var promise = Plotly.newPlot(gd, data, layout, config);
        var layoutShape = gd.layout.shapes[0];

        var xa = Axes.getFromId(gd, layoutShape.xref);
        var ya = Axes.getFromId(gd, layoutShape.yref);
        var x2p = function (v, shift) {
            var dataToPixel = helpers.getDataToPixel(gd, xa, shift);
            return dataToPixel(v);
        };
        var y2p = function (v, shift) {
            var dataToPixel = helpers.getDataToPixel(gd, ya, shift, true);
            return dataToPixel(v);
        };

        promise = promise.then(function () {
            var dragHandle =
                pointToMove === 'start' ? getResizeLineOverStartPointElement() : getResizeLineOverEndPointElement();

            var initialCoordinates = getShapeCoordinates(layoutShape, x2p, y2p);
            return drag({ node: dragHandle, dpos: [10, 10] }).then(function () {
                var finalCoordinates = getShapeCoordinates(layoutShape, x2p, y2p);

                if (pointToMove === 'start') {
                    expect(finalCoordinates.x0 - initialCoordinates.x0).toBeCloseTo(10);
                    expect(finalCoordinates.y0 - initialCoordinates.y0).toBeCloseTo(10);
                } else {
                    expect(finalCoordinates.x1 - initialCoordinates.x1).toBeCloseTo(10);
                    expect(finalCoordinates.y1 - initialCoordinates.y1).toBeCloseTo(10);
                }
            });
        });

        return promise.then(done);
    }

    function getPathCoordinates(pathString, x2p, y2p) {
        var coordinates = [];

        pathString.match(constants.segmentRE).forEach(function (segment) {
            var paramNumber = 0;
            var segmentType = segment.charAt(0);
            var xParams = constants.paramIsX[segmentType];
            var yParams = constants.paramIsY[segmentType];
            var nParams = constants.numParams[segmentType];
            var params = segment.slice(1).match(constants.paramRE);

            if (params) {
                params.forEach(function (param) {
                    if (paramNumber >= nParams) return;

                    if (xParams[paramNumber]) {
                        coordinates.push({ x: x2p(param) });
                    } else if (yParams[paramNumber]) {
                        coordinates.push({ y: y2p(param) });
                    }

                    paramNumber++;
                });
            }
        });

        return coordinates;
    }
});

describe('Test multi-axis shapes', function () {
    'use strict';

    var gd;

    beforeEach(function () {
        gd = createGraphDiv();
    });
    afterEach(destroyGraphDiv);

    function getShapesWithIndex(index) {
        return d3SelectAll('.shapelayer path[data-index="' + index + '"]');
    }

    function getBoundingBox(index) {
        var node = getShapesWithIndex(index).node();
        return node ? node.getBoundingClientRect() : null;
    }

    it('renders all shape types with array xref and yref values', function (done) {
        Plotly.newPlot(
            gd,
            [
                { x: [1, 2], y: [1, 2] },
                { x: [1, 2], y: [1, 2], xaxis: 'x2', yaxis: 'y2' }
            ],
            {
                xaxis: { domain: [0, 0.45] },
                yaxis: { domain: [0, 0.45] },
                xaxis2: { domain: [0.55, 1], anchor: 'y2' },
                yaxis2: { domain: [0.55, 1], anchor: 'x2' },
                shapes: [
                    { type: 'line', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1, x1: 2, y0: 1, y1: 2 },
                    { type: 'rect', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1.5, x1: 1.5, y0: 1.5, y1: 1.5 },
                    { type: 'circle', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1, x1: 2, y0: 1, y1: 2 },
                    { type: 'path', xref: ['x', 'x2'], yref: ['y', 'y2'], path: 'M1,1L2,2' }
                ]
            }
        )
            .then(function () {
                expect(getShapesWithIndex(0).size()).toBe(1);
                expect(getShapesWithIndex(1).size()).toBe(1);
                expect(getShapesWithIndex(2).size()).toBe(1);
                expect(getShapesWithIndex(3).size()).toBe(1);
            })
            .then(done, done.fail);
    });

    it('positions shapes correctly with side-by-side subplots', function (done) {
        Plotly.newPlot(
            gd,
            [
                { x: [1, 2], y: [1, 2] },
                { x: [1, 2], y: [1, 2], xaxis: 'x2', yaxis: 'y2' }
            ],
            {
                width: 800,
                height: 400,
                xaxis: { domain: [0, 0.45] },
                yaxis: { domain: [0, 0.45] },
                xaxis2: { domain: [0.55, 1], anchor: 'y2' },
                yaxis2: { domain: [0.55, 1], anchor: 'x2' },
                shapes: [
                    { type: 'line', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1, x1: 2, y0: 1, y1: 2 },
                    { type: 'rect', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1.5, x1: 1.5, y0: 1.5, y1: 1.5 },
                    { type: 'circle', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1, x1: 2, y0: 1, y1: 2 },
                    { type: 'path', xref: ['x', 'x2'], yref: ['y', 'y2'], path: 'M1,1L2,2' }
                ]
            }
        )
            .then(function () {
                var xa = gd._fullLayout.xaxis;
                var xa2 = gd._fullLayout.xaxis2;
                var ya = gd._fullLayout.yaxis;
                var ya2 = gd._fullLayout.yaxis2;

                var lineBBox = getBoundingBox(0);
                expect(lineBBox.left).toBeCloseTo(xa.l2p(1) + xa._offset);
                expect(lineBBox.right).toBeCloseTo(xa2.l2p(2) + xa2._offset);
                expect(lineBBox.bottom).toBeCloseTo(ya.l2p(1) + ya._offset);
                expect(lineBBox.top).toBeCloseTo(ya2.l2p(2) + ya2._offset);

                var rectBBox = getBoundingBox(1);
                expect(rectBBox.left).toBeCloseTo(xa.l2p(1.5) + xa._offset);
                expect(rectBBox.right).toBeCloseTo(xa2.l2p(1.5) + xa2._offset);
                expect(rectBBox.bottom).toBeCloseTo(ya.l2p(1.5) + ya._offset);
                expect(rectBBox.top).toBeCloseTo(ya2.l2p(1.5) + ya2._offset);

                var circleBBox = getBoundingBox(2);
                expect(circleBBox.left).toBeCloseTo(xa.l2p(1) + xa._offset);
                expect(circleBBox.right).toBeCloseTo(xa2.l2p(2) + xa2._offset);
                expect(circleBBox.bottom).toBeCloseTo(ya.l2p(1) + ya._offset);
                expect(circleBBox.top).toBeCloseTo(ya2.l2p(2) + ya2._offset);

                var pathBBox = getBoundingBox(3);
                expect(pathBBox.left).toBeCloseTo(xa.l2p(1) + xa._offset);
                expect(pathBBox.right).toBeCloseTo(xa2.l2p(2) + xa2._offset);
                expect(pathBBox.bottom).toBeCloseTo(ya.l2p(1) + ya._offset);
                expect(pathBBox.top).toBeCloseTo(ya2.l2p(2) + ya2._offset);
            })
            .then(done, done.fail);
    });

    it('positions shapes correctly with overlaid axes', function (done) {
        Plotly.newPlot(
            gd,
            [
                { x: [1, 2], y: [1, 2] },
                { x: [1, 2], y: [50, 100], yaxis: 'y2' }
            ],
            {
                width: 600,
                height: 400,
                yaxis: { range: [0, 10] },
                yaxis2: { overlaying: 'y', side: 'right', range: [0, 100] },
                shapes: [
                    { type: 'line', xref: 'x', yref: ['y', 'y2'], x0: 1, x1: 2, y0: 1, y1: 20 },
                    { type: 'rect', xref: 'x', yref: ['y', 'y2'], x0: 1.5, x1: 1.5, y0: 1.5, y1: 50 },
                    { type: 'circle', xref: 'x', yref: ['y', 'y2'], x0: 1, x1: 2, y0: 1, y1: 65 },
                    { type: 'path', xref: 'x', yref: ['y', 'y2'], path: 'M1,1L2,90' }
                ]
            }
        )
            .then(function () {
                var xa = gd._fullLayout.xaxis;
                var ya = gd._fullLayout.yaxis;
                var ya2 = gd._fullLayout.yaxis2;

                var lineBBox = getBoundingBox(0);
                expect(lineBBox.left).toBeCloseTo(xa.l2p(1) + xa._offset);
                expect(lineBBox.right).toBeCloseTo(xa.l2p(2) + xa._offset);
                expect(lineBBox.bottom).toBeCloseTo(ya.l2p(1) + ya._offset);
                expect(lineBBox.top).toBeCloseTo(ya2.l2p(20) + ya2._offset);

                var rectBBox = getBoundingBox(1);
                expect(rectBBox.left).toBeCloseTo(xa.l2p(1.5) + xa._offset);
                expect(rectBBox.right).toBeCloseTo(xa.l2p(1.5) + xa._offset);
                expect(rectBBox.bottom).toBeCloseTo(ya.l2p(1.5) + ya._offset);
                expect(rectBBox.top).toBeCloseTo(ya2.l2p(50) + ya2._offset);

                var circleBBox = getBoundingBox(2);
                expect(circleBBox.left).toBeCloseTo(xa.l2p(1) + xa._offset);
                expect(circleBBox.right).toBeCloseTo(xa.l2p(2) + xa._offset);
                expect(circleBBox.bottom).toBeCloseTo(ya.l2p(1) + ya._offset);
                expect(circleBBox.top).toBeCloseTo(ya2.l2p(65) + ya2._offset);

                var pathBBox = getBoundingBox(3);
                expect(pathBBox.left).toBeCloseTo(xa.l2p(1) + xa._offset);
                expect(pathBBox.right).toBeCloseTo(xa.l2p(2) + xa._offset);
                expect(pathBBox.bottom).toBeCloseTo(ya.l2p(1) + ya._offset);
                expect(pathBBox.top).toBeCloseTo(ya2.l2p(90) + ya2._offset);
            })
            .then(done, done.fail);
    });

    it('adjusts shape position when one referenced axis is zoomed', function (done) {
        Plotly.newPlot(
            gd,
            [
                { x: [0, 4], y: [0, 4] },
                { x: [0, 4], y: [0, 4], xaxis: 'x2', yaxis: 'y2' }
            ],
            {
                width: 800,
                height: 400,
                xaxis: { domain: [0, 0.45], range: [0, 4] },
                yaxis: { range: [0, 4] },
                xaxis2: { domain: [0.55, 1], anchor: 'y2', range: [0, 4] },
                yaxis2: { anchor: 'x2', range: [0, 4] },
                shapes: [
                    { type: 'line', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1, x1: 2, y0: 1, y1: 2 },
                    { type: 'rect', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1.5, x1: 1.5, y0: 1.5, y1: 1.5 },
                    { type: 'circle', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1, x1: 2, y0: 1, y1: 2 },
                    { type: 'path', xref: ['x', 'x2'], yref: ['y', 'y2'], path: 'M1,1L2,2' }
                ]
            }
        )
            .then(function () {
                return Plotly.relayout(gd, 'xaxis.range', [0, 2]);
            })
            .then(function () {
                var xa = gd._fullLayout.xaxis;
                var xa2 = gd._fullLayout.xaxis2;

                var lineExpectedLeft = xa.l2p(1) + xa._offset;
                var lineExpectedRight = xa2.l2p(2) + xa2._offset;
                var lineBBox = getBoundingBox(0);

                expect(lineBBox.left).toBeCloseTo(lineExpectedLeft);
                expect(lineBBox.right).toBeCloseTo(lineExpectedRight);

                var rectExpectedLeft = xa.l2p(1.5) + xa._offset;
                var rectExpectedRight = xa2.l2p(1.5) + xa2._offset;
                var rectBBox = getBoundingBox(1);

                expect(rectBBox.left).toBeCloseTo(rectExpectedLeft);
                expect(rectBBox.right).toBeCloseTo(rectExpectedRight);

                var circleExpectedLeft = xa.l2p(1) + xa._offset;
                var circleExpectedRight = xa2.l2p(2) + xa2._offset;
                var circleBBox = getBoundingBox(2);

                expect(circleBBox.left).toBeCloseTo(circleExpectedLeft);
                expect(circleBBox.right).toBeCloseTo(circleExpectedRight);

                var pathExpectedLeft = xa.l2p(1) + xa._offset;
                var pathExpectedRight = xa2.l2p(2) + xa2._offset;
                var pathBBox = getBoundingBox(3);

                expect(pathBBox.left).toBeCloseTo(pathExpectedLeft);
                expect(pathBBox.right).toBeCloseTo(pathExpectedRight);
            })
            .then(done, done.fail);
    });

    it('updates shape positions when axis range changes via relayout', function (done) {
        Plotly.newPlot(
            gd,
            [
                { x: [0, 4], y: [0, 4] },
                { x: [0, 4], y: [0, 4], xaxis: 'x2', yaxis: 'y2' }
            ],
            {
                width: 800,
                height: 400,
                xaxis: { domain: [0, 0.45], range: [0, 4] },
                yaxis: { range: [0, 4] },
                xaxis2: { domain: [0.55, 1], anchor: 'y2', range: [0, 4] },
                yaxis2: { anchor: 'x2', range: [0, 4] },
                shapes: [
                    { type: 'line', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1, x1: 2, y0: 1, y1: 2 },
                    { type: 'rect', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1.5, x1: 1.5, y0: 1.5, y1: 1.5 },
                    { type: 'circle', xref: ['x', 'x2'], yref: ['y', 'y2'], x0: 1, x1: 2, y0: 1, y1: 2 },
                    { type: 'path', xref: ['x', 'x2'], yref: ['y', 'y2'], path: 'M1,1L2,2' }
                ]
            }
        )
            .then(function () {
                return Plotly.relayout(gd, 'yaxis.range', [1, 5]);
            })
            .then(function () {
                var ya = gd._fullLayout.yaxis;
                var ya2 = gd._fullLayout.yaxis2;

                var lineExpectedBottom = ya.l2p(1) + ya._offset;
                var lineExpectedTop = ya2.l2p(2) + ya2._offset;
                var lineBBox = getBoundingBox(0);

                expect(lineBBox.bottom).toBeCloseTo(lineExpectedBottom);
                expect(lineBBox.top).toBeCloseTo(lineExpectedTop);

                var rectExpectedBottom = ya.l2p(1.5) + ya._offset;
                var rectExpectedTop = ya2.l2p(1.5) + ya2._offset;
                var rectBBox = getBoundingBox(1);

                expect(rectBBox.bottom).toBeCloseTo(rectExpectedBottom);
                expect(rectBBox.top).toBeCloseTo(rectExpectedTop);

                var circleExpectedBottom = ya.l2p(1) + ya._offset;
                var circleExpectedTop = ya2.l2p(2) + ya2._offset;
                var circleBBox = getBoundingBox(2);

                expect(circleBBox.bottom).toBeCloseTo(circleExpectedBottom);
                expect(circleBBox.top).toBeCloseTo(circleExpectedTop);

                var pathExpectedBottom = ya.l2p(1) + ya._offset;
                var pathExpectedTop = ya2.l2p(2) + ya2._offset;
                var pathBBox = getBoundingBox(3);

                expect(pathBBox.bottom).toBeCloseTo(pathExpectedBottom);
                expect(pathBBox.top).toBeCloseTo(pathExpectedTop);
            })
            .then(done, done.fail);
    });

    it('handles autorange', function (done) {
        Plotly.newPlot(
            gd,
            [
                { x: [1, 2], y: [1, 2] },
                { x: [1, 2], y: [1, 2], xaxis: 'x2', yaxis: 'y2' }
            ],
            {
                xaxis: { domain: [0, 0.45] },
                yaxis: { domain: [0, 0.45] },
                xaxis2: { domain: [0.55, 1], anchor: 'y2' },
                yaxis2: { domain: [0.55, 1], anchor: 'x2' },
                shapes: [
                    {
                        type: 'rect',
                        xref: ['x', 'x2'],
                        yref: ['y', 'y2'],
                        x0: 0,
                        x1: 5,
                        y0: 0,
                        y1: 5
                    }
                ]
            }
        )
            .then(function () {
                expect(gd._fullLayout.xaxis.range[0]).toBeCloseTo(-0.01);
                expect(gd._fullLayout.xaxis.range[1]).toBeCloseTo(2.14);
                expect(gd._fullLayout.yaxis.range[0]).toBeCloseTo(-0.02);
                expect(gd._fullLayout.yaxis.range[1]).toBeCloseTo(2.18);
                expect(gd._fullLayout.xaxis2.range[0]).toBeCloseTo(0.72);
                expect(gd._fullLayout.xaxis2.range[1]).toBeCloseTo(5.02);
                expect(gd._fullLayout.yaxis2.range[0]).toBeCloseTo(0.64);
                expect(gd._fullLayout.yaxis2.range[1]).toBeCloseTo(5.04);
            })
            .then(done, done.fail);
    });
});

describe('Shape labels with pixel sizemode', () => {
    let gd;
    beforeEach(() => {
        gd = createGraphDiv();
    });
    afterEach(destroyGraphDiv);

    const getLabelNodes = () => d3SelectAll('.shape-label-text');
    const data = [
        {
            type: 'scatter',
            x: [1, 2],
            y: [1, 2]
        }
    ];

    it('positions labels inside shapes with xsizemode/ysizemode pixel', (done) => {
        Plotly.newPlot(gd, data, {
            width: 600,
            height: 400,
            shapes: [
                {
                    type: 'circle',
                    label: { text: 'Circle Label' },
                    xref: 'x',
                    yref: 'y',
                    xsizemode: 'pixel',
                    ysizemode: 'pixel',
                    xanchor: 1.5,
                    yanchor: 1.5,
                    x0: -30,
                    x1: 30,
                    y0: -30,
                    y1: 30
                },
                {
                    type: 'rect',
                    label: { text: 'Rect Label' },
                    xref: 'x',
                    yref: 'y',
                    xsizemode: 'pixel',
                    ysizemode: 'pixel',
                    xanchor: 1.5,
                    yanchor: 1.5,
                    x0: -40,
                    x1: 40,
                    y0: -25,
                    y1: 25
                }
            ]
        })
            .then(() => {
                const labels = getLabelNodes();
                expect(labels.size()).toBe(2);

                const shapeNodes = d3SelectAll('.shapelayer .shape-group path');
                expect(shapeNodes.size()).toBe(2);

                // Each label should be positioned within or near its shape
                labels.each(function (_, i) {
                    const labelBB = this.getBoundingClientRect();
                    const shapeBB = shapeNodes[0][i].getBoundingClientRect();
                    // Label center should be inside the shape bounding box
                    const labelCenterX = labelBB.left + labelBB.width / 2;
                    const labelCenterY = labelBB.top + labelBB.height / 2;

                    expect(labelCenterX).toBeGreaterThan(shapeBB.left);
                    expect(labelCenterX).toBeLessThan(shapeBB.right);
                    expect(labelCenterY).toBeGreaterThan(shapeBB.top);
                    expect(labelCenterY).toBeLessThan(shapeBB.bottom);
                });
            })
            .then(done, done.fail);
    });

    it('positions labels inside shapes with paper ref and pixel sizemode', (done) => {
        Plotly.newPlot(gd, data, {
            width: 600,
            height: 400,
            shapes: [
                {
                    type: 'circle',
                    label: { text: 'Circle Label' },
                    xref: 'x',
                    xsizemode: 'pixel',
                    xanchor: 1.5,
                    x0: -25,
                    x1: 25,
                    yref: 'paper',
                    ysizemode: 'pixel',
                    yanchor: 0.5,
                    y0: -25,
                    y1: 25
                },
                {
                    type: 'rect',
                    label: { text: 'Rect Label' },
                    xref: 'x',
                    xsizemode: 'pixel',
                    xanchor: 1.5,
                    x0: -30,
                    x1: 30,
                    yref: 'paper',
                    ysizemode: 'pixel',
                    yanchor: 0.5,
                    y0: -20,
                    y1: 20
                }
            ]
        })
            .then(() => {
                const labels = getLabelNodes();
                expect(labels.size()).toBe(2);

                const shapeNodes = d3SelectAll('.shapelayer .shape-group path');

                labels.each(function (_, i) {
                    const labelBB = this.getBoundingClientRect();
                    const shapeBB = shapeNodes[0][i].getBoundingClientRect();
                    // Label center should be inside the shape bounding box
                    const labelCenterX = labelBB.left + labelBB.width / 2;
                    const labelCenterY = labelBB.top + labelBB.height / 2;

                    expect(labelCenterX).toBeGreaterThan(shapeBB.left);
                    expect(labelCenterX).toBeLessThan(shapeBB.right);
                    expect(labelCenterY).toBeGreaterThan(shapeBB.top);
                    expect(labelCenterY).toBeLessThan(shapeBB.bottom);
                });
            })
            .then(done, done.fail);
    });
});

describe('Shape labels with texttemplate on a multicategory axis', () => {
    let gd;
    beforeEach(() => {
        gd = createGraphDiv();
    });
    afterEach(destroyGraphDiv);

    it('renders the template without adding categories', (done) => {
        const data = [{
            type: 'bar',
            x: [
                ['2023', '2023', '2024', '2024'],
                ['H1', 'H2', 'H1', 'H2']
            ],
            y: [3, 5, 4, 6]
        }];
        const layout = {
            shapes: [{
                type: 'rect',
                xref: 'x',
                x0: 1.5,
                x1: 3.5,
                yref: 'paper',
                y0: 0,
                y1: 1,
                label: { texttemplate: '2024' }
            }]
        };

        Plotly.newPlot(gd, data, layout)
            .then(() => {
                expect(gd._fullLayout.xaxis._categories.length).toBe(4);
                expect(d3SelectAll('.shape-label-text').text()).toBe('2024');

                return Plotly.relayout(gd, 'shapes[0].label.texttemplate', '%{width}');
            })
            .then(() => {
                expect(d3SelectAll('.shape-label-text').text()).toBe('2');
            })
            .then(done, done.fail);
    });
});
