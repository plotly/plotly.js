var Plotly = require('../../../lib/index');
var Lib = require('../../../src/lib');

var ScatterGl = require('../../../src/traces/scattergl');
var ScatterGlHelpers = require('../../../src/traces/scattergl/helpers');
var TOO_MANY_POINTS = require('../../../src/traces/scattergl/constants').TOO_MANY_POINTS;

var createGraphDiv = require('../assets/create_graph_div');
var destroyGraphDiv = require('../assets/destroy_graph_div');
var failTest = require('../assets/fail_test');
var delay = require('../assets/delay');
var readPixel = require('../assets/read_pixel');
var checkTextTemplate = require('../assets/check_texttemplate');
const supplyAllDefaults = require('../assets/supply_defaults');

describe('scattergl marker symbol variants', function() {
    var symbolCases = [
        {symbols: ['circle', 0, '0'], isOpen: false, isDot: false},
        {symbols: ['circle-open', 100, '100'], isOpen: true, isDot: false},
        {symbols: ['circle-dot', 200, '200'], isOpen: false, isDot: true},
        {symbols: ['circle-open-dot', 300, '300'], isOpen: true, isDot: true}
    ];

    it('should detect open symbol variants', function() {
        symbolCases.forEach(function(symbolCase) {
            symbolCase.symbols.forEach(function(symbol) {
                expect(ScatterGlHelpers.isOpenSymbol(symbol)).toBe(
                    symbolCase.isOpen,
                    'symbol: ' + JSON.stringify(symbol)
                );
            });
        });
    });

    it('should detect dot symbol variants', function() {
        symbolCases.forEach(function(symbolCase) {
            symbolCase.symbols.forEach(function(symbol) {
                expect(ScatterGlHelpers.isDotSymbol(symbol)).toBe(
                    symbolCase.isDot,
                    'symbol: ' + JSON.stringify(symbol)
                );
            });
        });
    });
});

describe('scattergl defaults', () => {
    it('should coerce `cliponaxis` only for traces with markers', () => {
        const gd = {
            data: [
                { type: 'scattergl', mode: 'markers', y: [1] },
                { type: 'scattergl', mode: 'lines+markers', y: [1], cliponaxis: false },
                { type: 'scattergl', mode: 'lines', y: [1], cliponaxis: false },
                { type: 'scattergl', mode: 'text', y: [1], text: ['a'], cliponaxis: false }
            ]
        };
        supplyAllDefaults(gd);

        expect(gd._fullData.map((trace) => trace.cliponaxis)).toEqual([true, false, undefined, undefined]);
    });
});

describe('end-to-end scattergl tests', function() {
    var gd;

    beforeEach(function() {
        gd = createGraphDiv();
    });

    afterEach(function(done) {
        Plotly.purge(gd);
        destroyGraphDiv();
        setTimeout(done, 500);
    });

    it('@gl should create a plot with text labels', function(done) {
        Plotly.react(gd, [{
            type: 'scattergl',
            mode: 'text+lines',
            x: [1, 2, 3, 4, 5, 6, 7],
            y: [2, 3, 4, 5, 6, 7, 8],
            text: 'Test'
        }]).then(function() {
            var fullLayout = gd._fullLayout;
            var subplot = fullLayout._plots.xy;
            var scene = subplot._scene;
            expect(scene.glText.length).toEqual(1);
        }).then(done, done.fail);
    });

    it('@gl should update a plot with text labels', function(done) {
        Plotly.react(gd, [{
            type: 'scattergl',
            mode: 'text+lines',
            x: [1, 2, 3, 4, 5, 6, 7],
            y: [2, 3, 4, 5, 6, 7, 8],
            text: 'Test'
        }]).then(function() {
            var fullLayout = gd._fullLayout;
            var subplot = fullLayout._plots.xy;
            var scene = subplot._scene;
            expect(scene.glText.length).toEqual(1);

            // add plots
            return Plotly.react(gd, [
                {
                    type: 'scattergl',
                    mode: 'text+lines',
                    x: [1, 2, 3, 4, 5, 6, 7],
                    y: [2, 3, 4, 5, 6, 7, 8],
                    text: 'Test'
                },
                {
                    type: 'scattergl',
                    mode: 'text+lines',
                    x: [1, 2, 3, 4, 5, 6, 7],
                    y: [3, 4, 5, 6, 7, 8, 9],
                    text: 'Test 2'
                },
                {
                    type: 'scattergl',
                    mode: 'text+lines',
                    x: [1, 2, 3, 4, 5, 6, 7],
                    y: [4, 5, 6, 7, 8, 9, 10],
                    text: 'Test 3'
                }
            ]);
        }).then(function() {
            var fullLayout = gd._fullLayout;
            var subplot = fullLayout._plots.xy;
            var scene = subplot._scene;
            expect(scene.glText.length).toEqual(3);

            // remove plots
            return Plotly.react(gd, [
                {
                    type: 'scattergl',
                    mode: 'text+lines',
                    x: [1, 2, 3, 4, 5, 6, 7],
                    y: [2, 3, 4, 5, 6, 7, 8],
                    text: 'Test'
                },
                {
                    type: 'scattergl',
                    mode: 'text+lines',
                    x: [1, 2, 3, 4, 5, 6, 7],
                    y: [3, 4, 5, 6, 7, 8, 9],
                    text: 'Test 2'
                }
            ]);
        }).then(function() {
            var fullLayout = gd._fullLayout;
            var subplot = fullLayout._plots.xy;
            var scene = subplot._scene;
            expect(scene.glText.length).toEqual(2);
        }).then(done, done.fail);
    });

    ['text', 'texttemplate'].forEach(function(attr) {
        it('@gl should handle a plot with less ' + attr + ' labels than data points', function(done) {
            expect(function() {
                var mock = {
                    type: 'scattergl',
                    mode: 'markers+text',
                    x: [3, 2, 1, 0],
                    y: [0, 1, 4, 9],
                    textposition: 'top center'
                };
                mock[attr] = ['1', '2', '3'];
                Plotly.newPlot(gd, [mock])
                .then(function() {
                    expect(mock[attr].length).toBe(3);
                })
                .catch(failTest);
            }).not.toThrow();
            done();
        });
    });

    it('@gl should be able to toggle visibility', function(done) {
        var mock = require('../../image/mocks/gl2d_10.json');
        var _mock = Lib.extendDeep({}, mock);
        _mock.data[0].line.width = 5;

        function assertDrawCall(msg, exp) {
            var draw = gd._fullLayout._plots.xy._scene.scatter2d.draw;
            expect(draw).toHaveBeenCalledTimes(exp, msg);
            draw.calls.reset();
        }

        Plotly.newPlot(gd, _mock)
        .then(delay(30))
        .then(function() {
            spyOn(gd._fullLayout._plots.xy._scene.scatter2d, 'draw');
            return Plotly.restyle(gd, 'visible', 'legendonly');
        })
        .then(function() {
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 216, 200)[0]).toBe(0);
            assertDrawCall('legendonly', 0);

            return Plotly.restyle(gd, 'visible', true);
        })
        .then(function() {
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 216, 200)[0]).not.toBe(0);
            assertDrawCall('back to visible', 1);

            return Plotly.restyle(gd, 'visible', false);
        })
        .then(function() {
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 216, 200)[0]).toBe(0);
            assertDrawCall('visible false', 0);

            return Plotly.restyle(gd, 'visible', true);
        })
        .then(function() {
            assertDrawCall('back up', 1);
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 216, 200)[0]).not.toBe(0);
        })
        .then(done, done.fail);
    });

    it('@gl should be able to toggle trace with different modes', function(done) {
        Plotly.newPlot(gd, [{
            // a trace with all regl2d objects
            type: 'scattergl',
            mode: 'lines+markers+text',
            y: [1, 2, 1],
            text: ['a', 'b', 'c'],
            error_x: {value: 10},
            error_y: {value: 10},
            fill: 'tozeroy'
        }, {
            type: 'scattergl',
            mode: 'markers',
            y: [0, 1, -1]
        }])
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            spyOn(scene.fill2d, 'draw');
            spyOn(scene.line2d, 'draw');
            spyOn(scene.error2d, 'draw');
            spyOn(scene.scatter2d, 'draw');
            spyOn(scene.glText[0], 'render');

            return Plotly.restyle(gd, 'visible', 'legendonly', [0]);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            expect(scene.fill2d.draw).toHaveBeenCalledTimes(0);
            expect(scene.line2d.draw).toHaveBeenCalledTimes(0);
            expect(scene.error2d.draw).toHaveBeenCalledTimes(0);
            expect(scene.glText[0].render).toHaveBeenCalledTimes(0);
            expect(scene.scatter2d.draw).toHaveBeenCalledTimes(1);

            return Plotly.restyle(gd, 'visible', true, [0]);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            expect(scene.fill2d.draw).toHaveBeenCalledTimes(1);
            expect(scene.line2d.draw).toHaveBeenCalledTimes(1);
            expect(scene.error2d.draw).toHaveBeenCalledTimes(2, 'twice for x AND y');
            expect(scene.glText[0].render).toHaveBeenCalledTimes(1);
            expect(scene.scatter2d.draw).toHaveBeenCalledTimes(3, 'both traces have markers');
        })
        .then(done, done.fail);
    });

    it('@gl should clear error bars when toggling traces with mixed error bars', function(done) {
        function assertNoStaleErrorGroups(scene, msg) {
            scene.error2d.groups.forEach(function(group, i) {
                var hasSceneOptions = i < scene.count ?
                    scene.errorXOptions[i] :
                    scene.errorYOptions[i - scene.count];

                if(!hasSceneOptions && group) {
                    expect(group.count).toBe(0, msg + ': group ' + i);
                }
            });
        }

        function assertVisibleErrorBars(msg, exp) {
            var scene = gd._fullLayout._plots.xy._scene;
            var countSceneErrorYOptions = scene.errorYOptions.filter(function(opts) { return opts; }).length;
            var countDrawableErrorGroups = scene.error2d.groups.filter(function(group) { return group && group.count; }).length;

            expect(countSceneErrorYOptions).toBe(exp, msg + ' scene options');
            expect(countDrawableErrorGroups).toBe(exp, msg + ' renderer groups');
            assertNoStaleErrorGroups(scene, msg);
        }

        Plotly.newPlot(gd, [{
            type: 'scattergl',
            mode: 'lines',
            name: 'no error 1',
            x: [0, 1, 2],
            y: [0, 1, 0]
        }, {
            type: 'scattergl',
            mode: 'lines',
            name: 'my',
            x: [0, 1, 2],
            y: [1, 2, 1],
            error_y: {value: 0.2}
        }, {
            type: 'scattergl',
            mode: 'lines',
            name: 'no error 2',
            x: [0, 1, 2],
            y: [2, 3, 2]
        }, {
            type: 'scattergl',
            mode: 'lines',
            name: 'mz',
            x: [0, 1, 2],
            y: [3, 4, 3],
            error_y: {value: 0.2}
        }])
        .then(function() {
            assertVisibleErrorBars('base', 2);

            return Plotly.restyle(gd, 'visible', 'legendonly', [3]);
        })
        .then(function() {
            assertVisibleErrorBars('after hiding last error trace', 1);

            return Plotly.restyle(gd, 'visible', true, [3]);
        })
        .then(function() {
            assertVisibleErrorBars('after showing last error trace', 2);

            return Plotly.restyle(gd, 'visible', 'legendonly', [1]);
        })
        .then(function() {
            assertVisibleErrorBars('after hiding first error trace', 1);
        })
        .then(done, done.fail);
    });

    it('@gl should change plot type with incomplete data', function(done) {
        Plotly.newPlot(gd, [{}])
        .then(function() {
            expect(function() {
                return Plotly.restyle(gd, {type: 'scattergl', x: [[1]]}, 0);
            }).not.toThrow();
        })
        .then(function() {
            expect(function() {
                return Plotly.restyle(gd, {y: [[1]]}, 0);
            }).not.toThrow();
        })
        .then(done, done.fail);
    });

    it('@gl should restyle opacity', function(done) {
        // #2299
        spyOn(ScatterGl, 'calc').and.callThrough();

        var dat = [{
            x: [1, 2, 3],
            y: [1, 2, 3],
            type: 'scattergl',
            mode: 'markers'
        }];

        Plotly.newPlot(gd, dat, {width: 500, height: 500})
        .then(function() {
            expect(ScatterGl.calc).toHaveBeenCalledTimes(1);

            return Plotly.restyle(gd, {opacity: 0.1});
        })
        .then(function() {
            expect(ScatterGl.calc).toHaveBeenCalledTimes(2);
        })
        .then(done, done.fail);
    });

    it('@gl should update selected points', function(done) {
        // #2298
        var dat = [{
            x: [1],
            y: [1],
            type: 'scattergl',
            mode: 'markers',
            selectedpoints: [0]
        }];

        Plotly.newPlot(gd, dat, {
            width: 500,
            height: 500,
            dragmode: 'select'
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;

            expect(scene.count).toBe(1);
            expect(scene.selectBatch).toEqual([[0]]);
            expect(scene.unselectBatch).toEqual([[]]);
            spyOn(scene.scatter2d, 'draw');

            var trace = {
                x: [2],
                y: [1],
                text: ['a'],
                type: 'scattergl',
                mode: 'markers+text',
                marker: {color: 'red'}
            };

            return Plotly.addTraces(gd, trace);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;

            expect(scene.count).toBe(2);
            expect(scene.selectBatch).toEqual([[0], []]);
            expect(scene.unselectBatch).toEqual([[], []]);
            expect(scene.markerOptions.length).toBe(2);
            expect(scene.markerOptions[1].color).toEqual(new Uint8Array([255, 0, 0, 255]));
            expect(scene.textOptions.length).toBe(2);
            expect(scene.textOptions[1].color).toEqual('rgb(68, 68, 68)');
            expect(scene.scatter2d.draw).toHaveBeenCalled();

            return Plotly.restyle(gd, 'selectedpoints', null);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            var msg = 'clearing under dragmode select';

            expect(scene.selectBatch).toEqual([[], []], msg);
            expect(scene.unselectBatch).toEqual([[], []], msg);

            // scattergl uses different pathways for select/lasso & zoom/pan
            return Plotly.relayout(gd, 'dragmode', 'pan');
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            var msg = 'cleared under dragmode pan';

            expect(scene.selectBatch).toEqual([[], []], msg);
            expect(scene.unselectBatch).toEqual([[], []], msg);

            return Plotly.restyle(gd, 'selectedpoints', [[1, 2], [0]]);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            var msg = 'selecting via API under dragmode pan';

            expect(scene.selectBatch).toEqual([[1, 2], [0]], msg);
            expect(scene.unselectBatch).toEqual([[0], []], msg);

            return Plotly.restyle(gd, 'selectedpoints', null);
        })
        .then(function() {
            var scene = gd._fullLayout._plots.xy._scene;
            var msg = 'clearing under dragmode pan';

            expect(scene.selectBatch).toEqual([[], []], msg);
            expect(scene.unselectBatch).toEqual([[], []], msg);
        })
        .then(done, done.fail);
    });

    it('@gl should remove fill2d', function(done) {
        var mock = require('../../image/mocks/gl2d_axes_labels2.json');

        Plotly.newPlot(gd, mock.data, mock.layout)
        .then(delay(1000))
        .then(function() {
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 200, 160)[0]).not.toBe(0);

            return Plotly.restyle(gd, {fill: 'none'});
        })
        .then(function() {
            expect(readPixel(gd.querySelector('.gl-canvas-context'), 200, 160)[0]).toBe(0);
        })
        .then(done, done.fail);
    });

    it('@gl should convert modern CSS colors for lines, fill, error bars and text', (done) => {
        const orange = 'oklch(0.7 0.15 30)';
        const brown = 'lab(50% 40 59)';
        const orangeRgb = 'rgb(237, 118, 101)';
        const brownRgb = 'rgb(191, 87, 2)';

        Plotly.newPlot(gd, [
            {
                type: 'scattergl',
                mode: 'lines+text',
                x: [1, 2],
                y: [1, 2],
                text: ['a', 'b'],
                line: { color: orange },
                fill: 'tozeroy',
                fillcolor: brown,
                textfont: { color: [orange, brown] },
                error_x: { array: [0.1, 0.1] },
                error_y: { array: [0.1, 0.1], color: orange }
            }
        ])
            .then(() => {
                const scene = gd._fullLayout._plots.xy._scene;

                expect(scene.lineOptions[0].color).toBe(orangeRgb, 'line.color');
                expect(scene.fillOptions[0].fill).toBe(brownRgb, 'fillcolor');
                expect(scene.errorXOptions[0].color).toBe(orangeRgb, 'error_x.color with copy_ystyle');
                expect(scene.errorYOptions[0].color).toBe(orangeRgb, 'error_y.color');
                expect(scene.textOptions[0].color).toEqual([orangeRgb, brownRgb], 'textfont.color');

                return Plotly.restyle(gd, 'error_x.color', brown);
            })
            .then(() => {
                const scene = gd._fullLayout._plots.xy._scene;

                expect(scene.errorXOptions[0].color).toBe(brownRgb, 'error_x.color');
            })
            .then(done, done.fail);
    });

    it('@gl should be able to draw more than 4096 colors', function(done) {
        var x = [];
        var color = [];
        var N = 1e5;
        var w = 500;
        var h = 500;

        Lib.seedPseudoRandom();

        for(var i = 0; i < N; i++) {
            x.push(i);
            color.push(Lib.pseudoRandom());
        }

        Plotly.newPlot(gd, [{
            type: 'scattergl',
            mode: 'markers',
            x: x,
            y: color,
            marker: {
                color: color,
                colorscale: [
                    [0, 'rgb(255, 0, 0)'],
                    [0.5, 'rgb(0, 255, 0)'],
                    [1.0, 'rgb(0, 0, 255)']
                ]
            }
        }], {
            width: w,
            height: h,
            margin: {l: 0, t: 0, b: 0, r: 0}
        })
        .then(function() {
            var total = readPixel(gd.querySelector('.gl-canvas-context'), 0, 0, w, h)
                .reduce(function(acc, v) { return acc + v; }, 0);

            // the total value was 3777134 before PR
            // https://github.com/plotly/plotly.js/pull/2377
            // and 105545275 after.
            expect(total).toBeGreaterThan(4e6);
        })
        .then(done, done.fail);
    });

    it('@gl should work with typed array', function(done) {
        Plotly.newPlot(gd, [{
            type: 'scattergl',
            mode: 'markers',
            x: new Float32Array([1, 2, 3]),
            y: new Float32Array([1, 2, 1]),
            marker: {
                size: 20,
                colorscale: [[0, 'gray'], [1, 'red']],
                cmin: 0,
                cmax: 1,
                showscale: true,
                color: new Float32Array([0, 0.5, 1.0])
            }
        }])
        .then(function() {
            var opts = gd.calcdata[0][0].t._scene.markerOptions[0];

            expect(opts.colors).toBeCloseTo2DArray([
                [0.5, 0.5, 0.5, 1],
                [0.75, 0.25, 0.25, 1],
                [1, 0, 0, 1]
            ]);

            expect(opts.positions)
                .toBeCloseToArray([1, 1, 2, 2, 3, 1]);
        })
        .then(done, done.fail);
    });

    it('@gl should not cause infinite loops when coordinate arrays start/end with NaN', function(done) {
        function _assertPositions(msg, cont, exp) {
            var pos = gd._fullLayout._plots.xy._scene[cont]
                .map(function(opt) { return opt.positions; });
            expect(pos).toBeCloseTo2DArray(exp, 2, msg);
        }

        Plotly.newPlot(gd, [{
            type: 'scattergl',
            mode: 'lines',
            x: [1, 2, 3],
            y: [null, null, null]
        }, {
            type: 'scattergl',
            mode: 'lines',
            x: [1, 2, 3],
            y: [1, 2, null]
        }, {
            type: 'scattergl',
            mode: 'lines',
            x: [null, 2, 3],
            y: [1, 2, 3]
        }, {
            type: 'scattergl',
            mode: 'lines',
            x: [null, null, null],
            y: [1, 2, 3]
        }, {
        }])
        .then(function() {
            _assertPositions('base', 'lineOptions', [
                [],
                [1, 1, 2, 2],
                [2, 2, 3, 3],
                []
            ]);

            return Plotly.restyle(gd, 'fill', 'tozerox');
        })
        .then(function() {
            _assertPositions('tozerox', 'lineOptions', [
                [],
                [1, 1, 2, 2],
                [2, 2, 3, 3],
                []
            ]);
            _assertPositions('tozerox', 'fillOptions', [
                [0, undefined, 0, undefined],
                [0, 1, 1, 1, 2, 2, 0, 2],
                [0, 2, 2, 2, 3, 3, 0, 3],
                [0, undefined, 0, undefined]
            ]);

            return Plotly.restyle(gd, 'fill', 'tozeroy');
        })
        .then(function() {
            _assertPositions('tozeroy', 'lineOptions', [
                [],
                [1, 1, 2, 2],
                [2, 2, 3, 3],
                []
            ]);
            _assertPositions('tozeroy', 'fillOptions', [
                [undefined, 0, undefined, 0],
                [1, 0, 1, 1, 2, 2, 2, 0],
                [2, 0, 2, 2, 3, 3, 3, 0],
                [undefined, 0, undefined, 0]
            ]);
        })
        .then(done, done.fail);
    });

    it('@gl should reset the sanp to length after react and not to TOO_MANY_POINTS constant', function(done) {
        Lib.seedPseudoRandom();

        function fig(num) {
            var x = [];
            var y = [];
            for(var i = 0; i < num; i++) {
                x.push(Lib.pseudoRandom());
                y.push(Lib.pseudoRandom());
            }

            return {
                data: [{
                    x: x, y: y,
                    mode: 'lines+markers',
                    type: 'scattergl',
                    marker: {
                        size: 20,
                        color: 'rgba(0,0,255,0.5)'
                    }
                }]
            };
        }

        var getSnap = function() {
            return gd._fullLayout._plots.xy._scene.markerOptions[0].snap;
        };

        Plotly.newPlot(gd, fig(TOO_MANY_POINTS))
        .then(function() {
            expect(getSnap()).toEqual(TOO_MANY_POINTS);

            return Plotly.react(gd, fig(20));
        })
        .then(function() {
            expect(getSnap()).toEqual(20);

            return Plotly.react(gd, fig(TOO_MANY_POINTS + 1));
        })
        .then(function() {
            expect(getSnap()).toEqual(TOO_MANY_POINTS + 1);
        }).then(done, done.fail);
    });

    it('@gl should not throw when plot is called with a subset of scattergl calcdata', function (done) {
        var layout = {
            width: 300,
            height: 300,
            margin: { l: 0, r: 0, t: 0, b: 0 }
        };
        var config = { plotGlPixelRatio: 1 };

        Plotly.newPlot(gd, [{
            type: 'scattergl',
            mode: 'lines',
            x: [0, 1],
            y: [0, 1],
            line: { width: 10 }
        }, {
            type: 'scattergl',
            mode: 'lines',
            x: [0, 1],
            y: [1, 0],
            line: { width: 10 }
        }], layout, config)
            .then(function () {
                var subplot = gd._fullLayout._plots.xy;
                expect(subplot._scene.count).toBeGreaterThan(1);

                expect(function () {
                    ScatterGl.plot(gd, subplot, [gd.calcdata[1]]);
                }).not.toThrow();
            })
            .then(done, done.fail);
    });


    it('@gl should not throw when animating frames redraw=true', function (done) {
        var layout = {
            width: 400,
            height: 300,
            margin: { l: 0, r: 0, t: 0, b: 0 },
            xaxis: { range: [0, 30] },
            yaxis: { range: [0, 900] }
        };
        var config = { plotGlPixelRatio: 1 };

        function makeXY(n) {
            var x = [];
            var y = [];
            for (var i = 0; i < n; i++) {
                x.push(i);
                y.push(i * i);
            }
            return { x: x, y: y };
        }

        var xy0 = makeXY(0);
        var xy10 = makeXY(10);

        var data = [{
            type: 'scattergl',
            mode: 'markers',
            marker: { size: 5 },
            x: xy10.x,
            y: xy10.y
        }];

        var frames = [{
            name: '0',
            data: [{ x: xy0.x, y: xy0.y }]
        }, {
            name: '10',
            data: [{ x: xy10.x, y: xy10.y }]
        }];

        Plotly.newPlot(gd, data, layout, config)
            .then(function () {
                return Plotly.addFrames(gd, frames);
            })
            .then(function () {
                return Plotly.animate(gd, ['10'], {
                    mode: 'immediate',
                    frame: { duration: 0, redraw: true },
                    transition: { duration: 0 }
                });
            })
            .catch(failTest)
            .then(done);
    });

    it('@gl should draw into the plot area that domainpad leaves, not the whole domain', (done) => {
        const pixelRatio = 2;

        Plotly.newPlot(gd, [{type: 'scattergl', x: [1, 2, 3], y: [1, 3, 2]}], {
            width: 500,
            height: 400,
            margin: {l: 50, r: 50, t: 50, b: 50},
            xaxis: {domainpad: {left: 30, right: 10}},
            yaxis: {domainpad: {top: 40, bottom: 20}}
        }, {plotGlPixelRatio: pixelRatio})
        .then(() => {
            const fullLayout = gd._fullLayout;
            const xa = fullLayout.xaxis;
            const ya = fullLayout.yaxis;

            const viewport = fullLayout._plots.xy._scene.scatter2d.groups[0].viewport;
            expect(viewport.x).toBeCloseTo(xa._offset * pixelRatio, 3, 'x');
            expect(viewport.y).toBeCloseTo((fullLayout.height - ya._offset - ya._length) * pixelRatio, 3, 'y');
            expect(viewport.width).toBeCloseTo(xa._length * pixelRatio, 3, 'width');
            expect(viewport.height).toBeCloseTo(ya._length * pixelRatio, 3, 'height');

            // the viewport starts 30px in from the left margin and 20px up from the bottom margin
            expect(viewport.x).toBeCloseTo((50 + 30) * pixelRatio, 3, 'left padding');
            expect(viewport.y).toBeCloseTo((50 + 20) * pixelRatio, 3, 'bottom padding');
        })
        .then(done, done.fail);
    });

    it('@gl should draw the markers of `cliponaxis: false` traces past the axes, but not their lines and error bars', (done) => {
        const isDrawn = (x, y) => readPixel(gd.querySelector('.gl-canvas-context'), x, y)[3] !== 0;

        Plotly.newPlot(
            gd,
            [
                {
                    type: 'scattergl',
                    mode: 'lines+markers',
                    x: [-1, 1, 2],
                    y: [1, 1, 2],
                    marker: { size: 40 },
                    error_y: { array: [0, 2, 0] },
                    cliponaxis: false
                },
                { type: 'scattergl', mode: 'markers', x: [0.5], y: [0], marker: { size: 40 } }
            ],
            {
                width: 400,
                height: 400,
                margin: { l: 100, r: 100, t: 100, b: 100 },
                xaxis: { range: [0, 2] },
                yaxis: { range: [0, 2] },
                showlegend: false
            },
            { plotGlPixelRatio: 2 }
        )
            .then(() => {
                const scene = gd._fullLayout._plots.xy._scene;
                const plotArea = { x: 200, y: 200, width: 400, height: 400 };

                // the pad is the 20px marker radius: 40 device px, or 0.2 in data units
                expect(scene.scatter2d.groups[0].viewport).toEqual({ x: 160, y: 160, width: 480, height: 480 });
                expect(scene.scatter2d.groups[0].range).toBeCloseToArray([-0.2, -0.2, 2.2, 2.2]);
                expect(scene.scatter2d.groups[1].viewport).toEqual(plotArea);
                expect(scene.scatter2d.groups[1].range).toEqual([0, 0, 2, 2]);
                expect(scene.line2d.passes[0].viewport).toEqual(plotArea);
                expect(scene.error2d.groups[2].viewport).toEqual(plotArea);

                expect(isDrawn(620, 620)).toBe(true, 'marker past the top right corner');
                expect(isDrawn(220, 400)).toBe(true, 'line inside');
                expect(isDrawn(180, 400)).toBe(false, 'line past the left edge');
                expect(isDrawn(400, 560)).toBe(true, 'error bar inside');
                expect(isDrawn(400, 620)).toBe(false, 'error bar past the top edge');
                expect(isDrawn(300, 220)).toBe(true, 'default marker inside');
                expect(isDrawn(300, 180)).toBe(false, 'default marker past the bottom edge');
            })
            .then(done, done.fail);
    });

    it('@gl should pad the marker viewport of `cliponaxis: false` traces by the largest marker sprite', (done) => {
        const viewportLeft = ({ viewport }) => viewport.x;
        const assertViewportLeft = (expected, msg) => {
            const scene = gd._fullLayout._plots.xy._scene;
            expect(scene.scatter2d.groups.map(viewportLeft)).toEqual(expected, `scatter2d ${msg}`);
            expect(scene.select2d.groups.map(viewportLeft)).toEqual(expected, `select2d ${msg}`);
        };

        Plotly.newPlot(
            gd,
            [
                {
                    type: 'scattergl',
                    mode: 'markers',
                    x: [1],
                    y: [1],
                    marker: { size: 15, line: { width: 0.5 } },
                    cliponaxis: false
                },
                {
                    type: 'scattergl',
                    mode: 'markers',
                    x: [1],
                    y: [1],
                    marker: { size: 10, symbol: 'square', line: { width: 4 } },
                    cliponaxis: false
                },
                {
                    type: 'scattergl',
                    mode: 'markers',
                    x: [1, 2],
                    y: [1, 2],
                    marker: { size: [10, 30] },
                    selected: { marker: { size: 50 } },
                    selectedpoints: [0],
                    cliponaxis: false
                },
                {
                    type: 'scattergl',
                    mode: 'markers',
                    x: [1, 2],
                    y: [1, 2],
                    marker: { size: [10, 30], line: { width: [6, 2] } },
                    cliponaxis: false
                }
            ],
            {
                width: 400,
                height: 400,
                margin: { l: 100, r: 100, t: 100, b: 100 },
                xaxis: { range: [0, 2] },
                yaxis: { range: [0, 2] },
                showlegend: false
            },
            { plotGlPixelRatio: 2 }
        )
            .then(() => {
                const scene = gd._fullLayout._plots.xy._scene;
                assertViewportLeft(
                    [
                        // a circle pads by (15 + 0.5) / 2 = 7.75px, which is 15.5 device px and rounds up to 16
                        200 - 16,
                        // a square pads by its 10px size, which is 20 device px
                        200 - 20,
                        // the selected size and the 1px bubble border set the pad: (50 + 1) / 2 = 25.5px
                        200 - 51,
                        // the largest size and the largest border set the pad: (30 + 6) / 2 = 18px
                        200 - 36
                    ],
                    'with `cliponaxis: false`'
                );
                // the range grows by the same 16 device px: 2 * 16 / 400
                expect(scene.scatter2d.groups[0].range).toBeCloseToArray([-0.08, -0.08, 2.08, 2.08]);

                return Plotly.restyle(gd, 'cliponaxis', true);
            })
            .then(() => assertViewportLeft([200, 200, 200, 200], 'after the restyle to `cliponaxis: true`'))
            .then(done, done.fail);
    });
});

describe('Test scattergl autorange:', function() {
    describe('should return the same value as SVG scatter for ~small~ data', function() {
        var gd;

        beforeEach(function() {
            jasmine.DEFAULT_TIMEOUT_INTERVAL = 10000;
            gd = createGraphDiv();
        });

        afterEach(function() {
            Plotly.purge(gd);
            destroyGraphDiv();
        });

        var specs = [
            {name: 'lines+markers', fig: require('../../image/mocks/gl2d_10.json')},
            {name: 'bubbles', fig: require('../../image/mocks/gl2d_12.json')},
            {name: 'line on log axes', fig: require('../../image/mocks/gl2d_14.json')},
            {name: 'fill to zero', fig: require('../../image/mocks/gl2d_axes_labels2.json')},
            {name: 'annotations', fig: require('../../image/mocks/gl2d_annotations.json')}
        ];

        specs.forEach(function(s) {
            it('@gl - case ' + s.name, function(done) {
                var glRangeX;
                var glRangeY;

                // ensure the mocks have auto-range turned on
                var glFig = Lib.extendDeep({}, s.fig);
                Lib.extendDeep(glFig.layout, {xaxis: {autorange: true}});
                Lib.extendDeep(glFig.layout, {yaxis: {autorange: true}});

                var svgFig = Lib.extendDeep({}, glFig);
                svgFig.data.forEach(function(t) { t.type = 'scatter'; });

                Plotly.newPlot(gd, glFig).then(function() {
                    glRangeX = gd._fullLayout.xaxis.range;
                    glRangeY = gd._fullLayout.yaxis.range;
                })
                .then(function() {
                    return Plotly.newPlot(gd, svgFig);
                })
                .then(function() {
                    expect(gd._fullLayout.xaxis.range).toBeCloseToArray(glRangeX, 'x range');
                    expect(gd._fullLayout.yaxis.range).toBeCloseToArray(glRangeY, 'y range');
                })
                .then(done, done.fail);
            });
        });
    });

    describe('should return the approximative values for ~big~ data', function() {
        var gd;

        beforeEach(function() {
            jasmine.DEFAULT_TIMEOUT_INTERVAL = 10000;
            gd = createGraphDiv();
            // to avoid expansive draw calls (which could be problematic on CI)
            spyOn(ScatterGl, 'plot').and.callFake(function(gd) {
                gd._fullLayout._plots.xy._scene.scatter2d = {draw: function() {}};
                gd._fullLayout._plots.xy._scene.line2d = {draw: function() {}};
            });
        });

        afterEach(function() {
            Plotly.purge(gd);
            destroyGraphDiv();
        });

        // threshold for 'fast' axis expansion routine
        var N = 1e5;
        var x = new Array(N);
        var y = new Array(N);
        var ms = new Array(N);

        Lib.seedPseudoRandom();

        for(var i = 0; i < N; i++) {
            x[i] = Lib.pseudoRandom();
            y[i] = Lib.pseudoRandom();
            ms[i] = 10 * Lib.pseudoRandom() + 20;
        }

        it('@gl - case scalar marker.size', function(done) {
            Plotly.newPlot(gd, [{
                type: 'scattergl',
                mode: 'markers',
                x: x,
                y: y,
                marker: {size: 10}
            }])
            .then(function() {
                expect(gd._fullLayout.xaxis.range).toBeCloseToArray([-0.079, 1.079], 2, 'x range');
                expect(gd._fullLayout.yaxis.range).toBeCloseToArray([-0.105, 1.105], 2, 'y range');
            })
            .then(done, done.fail);
        });

        it('@gl - case array marker.size', function(done) {
            Plotly.newPlot(gd, [{
                type: 'scattergl',
                mode: 'markers',
                x: x,
                y: y,
                marker: {size: ms}
            }])
            .then(function() {
                expect(gd._fullLayout.xaxis.range).toBeCloseToArray([-0.119, 1.119], 2, 'x range');
                expect(gd._fullLayout.yaxis.range).toBeCloseToArray([-0.199, 1.199], 2, 'y range');
            })
            .then(done, done.fail);
        });

        it('@gl - case mode:lines', function(done) {
            Plotly.newPlot(gd, [{
                type: 'scattergl',
                mode: 'lines',
                y: y,
            }])
            .then(function() {
                expect(gd._fullLayout.xaxis.range).toBeCloseToArray([0, N - 1], 2, 'x range');
                expect(gd._fullLayout.yaxis.range).toBeCloseToArray([-0.0555, 1.0555], 2, 'y range');
            })
            .then(done, done.fail);
        });
    });
});

describe('Test texttemplate for scattergl', function() {
    checkTextTemplate([{
        type: 'scattergl',
        mode: 'text+lines',
        x: [1, 2, 3, 4],
        y: [2, 3, 4, 5],
        text: ['A', 'B', 'C', 'D'],
    }], '@gl', [
        ['%{text}: %{x}, %{y}', ['A: 1, 2', 'B: 2, 3', 'C: 3, 4', 'D: 4, 5']],
        [['%{x}', '%{x}', '%{text}', '%{y}'], ['1', '2', 'C', '5']]
    ]);

    checkTextTemplate({
        data: [{
            type: 'scattergl',
            mode: 'text',
            x: ['a', 'b'],
            y: ['1000', '1200']
        }],
        layout: {
            xaxis: { tickprefix: '*', ticksuffix: '*' },
            yaxis: { tickprefix: '$', ticksuffix: ' !', tickformat: '.2f'}
        }
    }, '@gl', [
        ['%{x} is %{y}', ['*a* is $1000.00 !', '*b* is $1200.00 !']]
    ]);

    checkTextTemplate({
        data: [{
            type: 'scattergl',
            mode: 'text',
            y: ['1000', '1200']
        }],
        layout: {
            xaxis: { tickprefix: '*', ticksuffix: '*' },
            yaxis: { tickprefix: '$', ticksuffix: ' !', tickformat: '.2f'}
        }
    }, '@gl', [
        ['%{x} is %{y}', ['*0* is $1000.00 !', '*1* is $1200.00 !']]
    ]);
});
