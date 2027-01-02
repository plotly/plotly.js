var Plotly = require('../../../lib/index');
var Lib = require('../../../src/lib');
var supplyDefaults = require('../../../src/traces/bar3d').supplyDefaults;
var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');

var mouseEvent = require('../assets/mouse_event');
var delay = require('../assets/delay');

var customAssertions = require('../assets/custom_assertions');
var assertHoverLabelContent = customAssertions.assertHoverLabelContent;

function basicBar3dTrace(extra) {
    return Lib.extendDeep({
        type: 'bar3d',
        x: [1, 2, 3],
        y: [1, 1, 1],
        value: [1, 2, 3]
    }, extra || {});
}

function createGridBar3dFig(extra) {
    return Lib.extendDeep({
        data: [{
            type: 'bar3d',
            x: [0, 1, 0, 1],
            y: [0, 0, 1, 1],
            value: [1, 2, 3, 4],
            marker: {fill: 1}
        }],
        layout: {
            width: 400,
            height: 400,
            margin: {l: 0, t: 0, r: 0, b: 0},
            scene: {
                camera: {
                    projection: {type: 'orthographic'},
                    eye: {x: -0.125, y: -1, z: 0.75},
                    center: {x: 0, y: 0, z: 0}
                }
            }
        }
    }, extra || {});
}

describe('Test bar3d', function() {
    'use strict';

    describe('supplyDefaults', function() {
        var defaultColor = '#444';
        var layout = {_dfltTitle: {colorbar: 'cb'}, font: {color: '#444'}};

        var traceIn, traceOut;

        beforeEach(function() {
            traceOut = {};
        });

        it('should set \'visible\' to false if \'x\' isn\'t provided', function() {
            traceIn = {
                y: [1, 1, 1],
                value: [1, 2, 3]
            };

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.visible).toBe(false);
        });

        it('should set \'visible\' to false if \'y\' isn\'t provided', function() {
            traceIn = {
                x: [1, 2, 3],
                value: [1, 2, 3]
            };

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.visible).toBe(false);
        });

        it('should set \'visible\' to false if \'value\' isn\'t provided', function() {
            traceIn = {
                x: [1, 2, 3],
                y: [1, 1, 1]
            };

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.visible).toBe(false);
        });

        it('should set \'visible\' to false if \'x\' is empty', function() {
            traceIn = {
                x: [],
                y: [1, 1, 1],
                value: [1, 2, 3]
            };

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.visible).toBe(false);
        });

        it('should set \'visible\' to false if \'y\' is empty', function() {
            traceIn = {
                x: [1, 2, 3],
                y: [],
                value: [1, 2, 3]
            };

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.visible).toBe(false);
        });

        it('should set \'visible\' to false if \'value\' is empty', function() {
            traceIn = {
                x: [1, 2, 3],
                y: [1, 1, 1],
                value: []
            };

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.visible).toBe(false);
        });

        it('should default \'xgap\' and \'ygap\' to 0.2', function() {
            traceIn = basicBar3dTrace();

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.xgap).toBe(0.2);
            expect(traceOut.ygap).toBe(0.2);
        });

        it('should default \'showbase\' to false', function() {
            traceIn = basicBar3dTrace();

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.showbase).toBe(false);
        });

        it('should coerce contour style attributes if contour line is enabled', function() {
            traceIn = basicBar3dTrace({
                contour: {show: true}
            });

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.contour.color).toEqual('#444');
            expect(traceOut.contour.width).toEqual(2);
        });

        it('should not coerce contour attributes when contour line is disabled', function() {
            traceIn = basicBar3dTrace({
                contour: {show: false}
            });

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.contour.color).toBeUndefined();
            expect(traceOut.contour.width).toBeUndefined();
        });

        it('should default \'marker.coloring\' to \'heatmap\'', function() {
            traceIn = basicBar3dTrace();

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.marker.coloring).toBe('heatmap');
        });

        it('should coerce colorscale attributes when \'marker.coloring\' is \'heatmap\'', function() {
            traceIn = basicBar3dTrace({
                marker: {coloring: 'heatmap'}
            });

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.colorscale).toBeDefined();
            expect(traceOut.cauto).toBe(true);
            expect(traceOut.reversescale).toBe(false);
            expect(traceOut.marker.color).toBeUndefined();
        });

        it('should coerce colorscale attributes when \'marker.coloring\' is \'fill\'', function() {
            traceIn = basicBar3dTrace({
                marker: {coloring: 'fill'}
            });

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.colorscale).toBeDefined();
            expect(traceOut.marker.color).toBeUndefined();
        });

        it('should not coerce colorscale attributes when \'marker.coloring\' is \'color\'', function() {
            traceIn = basicBar3dTrace({
                marker: {coloring: 'color'}
            });

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.colorscale).toBeUndefined();
            expect(traceOut.cauto).toBeUndefined();
            expect(traceOut.marker.color).toBe('#eee');
        });

        it('should coerce a single \'marker.color\' when \'marker.coloring\' is \'color\'', function() {
            traceIn = basicBar3dTrace({
                marker: {coloring: 'color', color: 'red'}
            });

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.marker.color).toBe('red');
        });

        it('should coerce an array \'marker.color\' when \'marker.coloring\' is \'color\'', function() {
            traceIn = basicBar3dTrace({
                marker: {coloring: 'color', color: ['red', 'green', 'blue']}
            });

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.marker.color).toEqual(['red', 'green', 'blue']);
        });

        it('should inherit layout.calendar', function() {
            traceIn = basicBar3dTrace();
            supplyDefaults(traceIn, traceOut, defaultColor, Lib.extendFlat({calendar: 'islamic'}, layout));

            expect(traceOut.xcalendar).toBe('islamic');
            expect(traceOut.ycalendar).toBe('islamic');
            expect(traceOut.zcalendar).toBe('islamic');
        });

        it('should take its own calendars', function() {
            traceIn = basicBar3dTrace({
                xcalendar: 'coptic',
                ycalendar: 'ethiopian',
                zcalendar: 'mayan'
            });

            supplyDefaults(traceIn, traceOut, defaultColor, layout);
            expect(traceOut.xcalendar).toBe('coptic');
            expect(traceOut.ycalendar).toBe('ethiopian');
            expect(traceOut.zcalendar).toBe('mayan');
        });
    });

    describe('restyle', function() {
        afterEach(destroyGraphDiv);

        it('@gl should clear *cauto* when restyle *cmin* and/or *cmax*', function(done) {
            var gd = createGraphDiv();

            function _assert(user, full) {
                var trace = gd.data[0];
                var fullTrace = gd._fullData[0];

                expect(trace.cauto).toBe(user[0], 'user cauto');
                expect(trace.cmin).toBe(user[1], 'user cmin');
                expect(trace.cmax).toBe(user[2], 'user cmax');
                expect(fullTrace.cauto).toBe(full[0], 'full cauto');
                expect(fullTrace.cmin).toBe(full[1], 'full cmin');
                expect(fullTrace.cmax).toBe(full[2], 'full cmax');
            }

            Plotly.newPlot(gd, [basicBar3dTrace()])
            .then(function() {
                _assert([undefined, undefined, undefined], [true, 1, 3]);

                return Plotly.restyle(gd, 'cmin', 0);
            })
            .then(function() {
                _assert([false, 0, undefined], [false, 0, 3]);

                return Plotly.restyle(gd, 'cmax', 10);
            })
            .then(function() {
                _assert([false, 0, 10], [false, 0, 10]);

                return Plotly.restyle(gd, 'cauto', true);
            })
            .then(function() {
                _assert([true, 0, 10], [true, 1, 3]);

                return Plotly.purge(gd);
            })
            .then(done, done.fail);
        });
    });

    describe('hover', function() {
        var gd;

        beforeEach(function() {
            gd = createGraphDiv();
        });

        afterEach(function() {
            Plotly.purge(gd);
            destroyGraphDiv();
        });

        it('@gl should display hover labels', function(done) {
            var fig = createGridBar3dFig();

            function _hover(x, y) {
                mouseEvent('mouseover', x, y);
                return delay(20)();
            }

            Plotly.newPlot(gd, fig)
            .then(delay(20))
            .then(function() { return _hover(150, 150); })
            .then(function() {
                assertHoverLabelContent({nums: ['x: 0', 'y: 1', 'z: 3'].join('\n')});
            })
            .then(delay(20))
            .then(function() { return _hover(250, 150); })
            .then(function() {
                assertHoverLabelContent({nums: ['x: 1', 'y: 1', 'z: 4'].join('\n')});
            })
            .then(delay(20))
            .then(function() { return _hover(150, 250); })
            .then(function() {
                assertHoverLabelContent({nums: ['x: 0', 'y: 0', 'z: 1'].join('\n')});
            })
            .then(delay(20))
            .then(function() { return _hover(250, 250); })
            .then(function() {
                assertHoverLabelContent({nums: ['x: 1', 'y: 0', 'z: 2'].join('\n')});
            })
            .then(function() {
                return Plotly.restyle(gd, 'hovertext', [fig.data[0].value.map(function(v) {
                    return '!! ' + v + ' !!';
                })]);
            })
            .then(delay(20))
            .then(function() { return _hover(250, 250); })
            .then(function() {
                assertHoverLabelContent({nums: ['x: 1', 'y: 0', 'z: 2', '!! 2 !!'].join('\n')});
            })
            .then(function() {
                return Plotly.restyle(gd, 'hovertemplate', 'custom: %{z}<extra>!!</extra>');
            })
            .then(delay(20))
            .then(function() { return _hover(250, 250); })
            .then(function() {
                assertHoverLabelContent({nums: 'custom: 2', name: '!!'});
            })
            .then(done, done.fail);
        });
    });

    describe('dimension and expected visibility check and cell/position tests', function() {
        var gd;

        beforeEach(function() {
            gd = createGraphDiv();
        });

        afterEach(function() {
            Plotly.purge(gd);
            destroyGraphDiv();
        });

        function assertVisibility(exp, msg) {
            expect(gd._fullData[0]).not.toBe(undefined, 'no visibility!');
            expect(gd._fullData[0].visible).toBe(exp, msg);
        }

        function assertPositions(exp, msg) {
            expect(gd._fullLayout.scene._scene.glplot.objects[0].positions.length).toBe(exp, msg);
        }

        function assertCells(exp, msg) {
            expect(gd._fullLayout.scene._scene.glplot.objects[0].cells.length).toBe(exp, msg);
        }

        it('@gl bar3d should be invisible when \'x\' is missing', function(done) {
            Plotly.newPlot(gd, [{
                type: 'bar3d',
                y: [1, 1, 1],
                value: [1, 2, 3]
            }])
            .then(function() {
                assertVisibility(false, 'to be invisible');
            })
            .then(done, done.fail);
        });

        it('@gl bar3d should be invisible when \'y\' is missing', function(done) {
            Plotly.newPlot(gd, [{
                type: 'bar3d',
                x: [1, 2, 3],
                value: [1, 2, 3]
            }])
            .then(function() {
                assertVisibility(false, 'to be invisible');
            })
            .then(done, done.fail);
        });

        it('@gl bar3d should be invisible when \'value\' is missing', function(done) {
            Plotly.newPlot(gd, [{
                type: 'bar3d',
                x: [1, 2, 3],
                y: [1, 1, 1]
            }])
            .then(function() {
                assertVisibility(false, 'to be invisible');
            })
            .then(done, done.fail);
        });

        it('@gl bar3d should create 8 vertices and 10 faces per bar by default (no base, full fill)', function(done) {
            Plotly.newPlot(gd, [basicBar3dTrace()])
            .then(function() {
                assertVisibility(true, 'to be visible');
                assertPositions(3 * 8, 'to be OK positions');
                assertCells(3 * 10, 'to be OK cells');
            })
            .then(done, done.fail);
        });

        it('@gl bar3d should create 12 faces per bar when \'showbase\' is true', function(done) {
            Plotly.newPlot(gd, [basicBar3dTrace({showbase: true})])
            .then(function() {
                assertVisibility(true, 'to be visible');
                assertPositions(3 * 8, 'to be OK positions');
                assertCells(3 * 12, 'to be OK cells');
            })
            .then(done, done.fail);
        });

        it('@gl bar3d should create no mesh when \'marker.fill\' is 0', function(done) {
            Plotly.newPlot(gd, [basicBar3dTrace({marker: {fill: 0}})])
            .then(function() {
                assertVisibility(true, 'to be visible');
                assertPositions(0, 'to be OK positions');
                assertCells(0, 'to be OK cells');
            })
            .then(done, done.fail);
        });
    });

    describe('arrayOk marker.color', function() {
        var gd;

        beforeEach(function() {
            gd = createGraphDiv();
        });

        afterEach(function() {
            Plotly.purge(gd);
            destroyGraphDiv();
        });

        it('@gl should assign each bar its own color from an array', function(done) {
            Plotly.newPlot(gd, [basicBar3dTrace({
                marker: {coloring: 'color', color: ['red', 'green', 'blue']}
            })])
            .then(function() {
                var meshColor = gd._fullData[0]._meshColor;

                expect(meshColor.length).toBe(24, 'one color per vertex (3 bars x 8 vertices)');
                expect(meshColor.slice(0, 8)).toEqual(new Array(8).fill('red'));
                expect(meshColor.slice(8, 16)).toEqual(new Array(8).fill('green'));
                expect(meshColor.slice(16, 24)).toEqual(new Array(8).fill('blue'));
            })
            .then(done, done.fail);
        });

        it('@gl should fall back to the default color for missing array entries', function(done) {
            Plotly.newPlot(gd, [basicBar3dTrace({
                marker: {coloring: 'color', color: ['red']}
            })])
            .then(function() {
                var meshColor = gd._fullData[0]._meshColor;

                expect(meshColor.slice(0, 8)).toEqual(new Array(8).fill('red'));
                expect(meshColor.slice(8, 16)).toEqual(new Array(8).fill('#eee'));
                expect(meshColor.slice(16, 24)).toEqual(new Array(8).fill('#eee'));
            })
            .then(done, done.fail);
        });
    });

    describe('minDiff computation', function() {
        var gd;

        beforeEach(function() {
            gd = createGraphDiv();
        });

        afterEach(function() {
            Plotly.purge(gd);
            destroyGraphDiv();
        });

        it('@gl should compute _minDiffX and _minDiffY for unit-spaced data', function(done) {
            Plotly.newPlot(gd, [{
                type: 'bar3d',
                x: [1, 2, 3, 1, 2, 3],
                y: [1, 1, 1, 2, 2, 2],
                value: [1, 2, 3, 4, 5, 6]
            }])
            .then(function() {
                var fullTrace = gd._fullData[0];
                expect(fullTrace._minDiffX).toBe(1);
                expect(fullTrace._minDiffY).toBe(1);
            })
            .then(done, done.fail);
        });

        it('@gl should compute _minDiffX and _minDiffY for non-unit-spaced data', function(done) {
            Plotly.newPlot(gd, [{
                type: 'bar3d',
                x: [0, 2, 4, 6],
                y: [0, 5, 10, 15],
                value: [1, 2, 3, 4]
            }])
            .then(function() {
                var fullTrace = gd._fullData[0];
                expect(fullTrace._minDiffX).toBe(2);
                expect(fullTrace._minDiffY).toBe(5);
            })
            .then(done, done.fail);
        });

        it('@gl should default to 1 for a single bar', function(done) {
            Plotly.newPlot(gd, [{
                type: 'bar3d',
                x: [3],
                y: [4],
                value: [5]
            }])
            .then(function() {
                var fullTrace = gd._fullData[0];
                expect(fullTrace._minDiffX).toBe(1);
                expect(fullTrace._minDiffY).toBe(1);
            })
            .then(done, done.fail);
        });
    });
});
