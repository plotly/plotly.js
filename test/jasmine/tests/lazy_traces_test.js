const Plotly = require('../../../lib/index-lazy');
const CorePlotly = require('../../../lib/core');
require('../../../lib/index');
const Registry = require('../../../src/registry');
const { BY_TRACE_TYPE } = require('../../../src/lazy_components');
const { withLazyTraces } = require('../../../src/lazy_traces');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');

describe('Lazy traces', () => {
    describe('withLazyTraces', () => {
        let api, calls, core, loaders, lazy, methods, registry;
        beforeEach(() => {
            calls = [];
            const log = (name) => (...args) => {
                calls.push(name);
                return args[0];
            };
            methods = {};
            core = { version: '1', register: (m) => calls.push('register ' + m) };
            for (const name of ['newPlot', 'react', 'restyle', 'update', 'addTraces', 'addFrames', 'animate', 'redraw', 'relayout', 'toImage', 'downloadImage', '_guiRelayout', '_guiRestyle', '_guiUpdate']) {
                methods[name] = log(name);
            }
            const loader = (name) => () => {
                calls.push('load ' + name);
                return Promise.resolve({ default: name });
            };
            const components = {};
            for (const name of ['calendars', 'colorbar', 'errorbars', 'selections', 'shapes', 'rangeslider']) components[name] = loader(name);
            const traces = {};
            for (const name of ['bar', 'pie', 'heatmap', 'ohlc']) traces[name] = loader(name);
            loaders = { components, traces };
            registry = { apiMethodRegistry: { ...methods }, componentsRegistry: { legend: 1, fx: 2, modebar: 3, grid: 4 } };
            api = registry.apiMethodRegistry;
            lazy = withLazyTraces(core, loaders, registry);
        });

        it('calls the method at once when nothing is missing', () => {
            expect(lazy.newPlot('gd', [{ type: 'scatter' }, {}], {})).toBe('gd');
            expect(calls).toEqual(['newPlot']);
            expect(lazy.version).toBe('1');
        });

        it('loads each trace type once, before the method runs', async () => {
            await lazy.newPlot('gd', [{ type: 'bar' }, { type: 'bar' }]);
            expect(calls).toEqual(['load bar', 'register bar', 'newPlot']);
            lazy.react('gd', [{ type: 'bar' }]);
            expect(calls.length).toBe(4);
        });

        it('keeps the order of calls while a trace loads', async () => {
            lazy.newPlot('gd', [{ type: 'bar' }]);
            await lazy.relayout('gd', {});
            expect(calls).toEqual(['load bar', 'register bar', 'newPlot', 'relayout']);
        });

        [
            ['newPlot', ['gd', { data: [{ type: 'pie' }] }]],
            ['newPlot', ['gd', { data: [], frames: [{ data: [{ type: 'pie' }] }] }]],
            ['addTraces', ['gd', { type: 'pie' }]],
            ['restyle', ['gd', 'type', 'pie']],
            ['restyle', ['gd', { type: ['scatter', 'pie'] }]],
            ['update', ['gd', { type: 'pie' }, {}]],
            ['addFrames', ['gd', [{ data: [{ type: 'pie' }] }]]],
            ['animate', ['gd', { data: [{ type: 'pie' }] }]],
            ['toImage', [{ data: [{ type: 'pie' }] }]]
        ].forEach(([name, args]) => {
            it(`finds the trace type in ${name}(${JSON.stringify(args)})`, async () => {
                await lazy[name](...args);
                expect(calls).toEqual(['load pie', 'register pie', name]);
            });
        });

        it('wraps the methods in the registry too', async () => {
            await api._guiRestyle('gd', 'type', 'pie');
            await api.restyle('gd', { type: 'bar' });
            expect(calls).toEqual(['load pie', 'register pie', '_guiRestyle', 'load bar', 'register bar', 'restyle']);
        });

        it('finds new trace types in the data of a graph div', async () => {
            const gd = createGraphDiv();
            gd.data = [{ type: 'pie' }];
            await lazy.redraw(gd);
            await lazy.redraw(gd.id);
            destroyGraphDiv();
            expect(calls).toEqual(['load pie', 'register pie', 'redraw', 'redraw']);
        });

        [
            [[{ xcalendar: 'hebrew' }], {}],
            [[], { calendar: 'hebrew' }],
            [[], { xaxis2: { calendar: 'hebrew' } }],
            [[], { scene: { zaxis: { calendar: 'hebrew' } } }]
        ].forEach(([data, layout]) => {
            it(`loads the calendars for ${JSON.stringify([data, layout])}`, async () => {
                await lazy.newPlot('gd', data, layout);
                expect(calls).toEqual(['load calendars', 'register calendars', 'newPlot']);
            });
        });

        [
            ['newPlot', ['gd', [{ y: [1], error_y: { array: [1] } }]], ['errorbars']],
            ['newPlot', ['gd', [{ marker: { color: [1], showscale: true } }]], ['colorbar']],
            ['newPlot', ['gd', [{ marker: { color: [1], coloraxis: 'coloraxis' } }]], ['colorbar']],
            ['newPlot', ['gd', [{ type: 'heatmap' }]], ['heatmap', 'colorbar']],
            ['newPlot', ['gd', [{ type: 'ohlc' }]], ['ohlc', 'rangeslider']],
            ['newPlot', ['gd', { data: [], layout: { shapes: [{}] } }], ['shapes']],
            ['newPlot', ['gd', [], { dragmode: 'lasso' }], ['selections', 'shapes']],
            ['newPlot', ['gd', [], { clickmode: 'event+select' }], ['selections', 'shapes']],
            ['newPlot', ['gd', [], { template: { layout: { shapes: [{}] } } }], ['shapes']],
            ['newPlot', ['gd', [], { template: { data: { bar: [{ error_y: { visible: true }, marker: { showscale: true } }] } } }], ['errorbars', 'colorbar']],
            ['relayout', ['gd', 'dragmode', 'drawline'], ['selections', 'shapes']],
            ['relayout', ['gd', { 'xaxis2.rangeslider.visible': true }], ['rangeslider']],
            ['relayout', ['gd', { 'shapes[0].x0': 2 }], ['shapes']],
            ['restyle', ['gd', 'error_x.visible', true], ['errorbars']],
            ['update', ['gd', {}, { shapes: [{}] }], ['shapes']],
            ['addFrames', ['gd', [{ layout: { shapes: [{}] } }]], ['shapes']]
        ].forEach(([name, args, names]) => {
            it(`loads ${names} for ${name}(${JSON.stringify(args)})`, async () => {
                await lazy[name](...args);
                expect(calls).toEqual([...names.map((n) => 'load ' + n), ...names.map((n) => 'register ' + n), name]);
            });
        });

        it('does not load components that a figure turns off, or that a template only styles', () => {
            const axis = { rangeslider: { visible: false } };
            const template = {
                data: { bar: [{ error_y: { color: 'red' }, marker: { colorbar: { ticks: '' } } }] },
                layout: { coloraxis: { colorbar: { ticks: '' } }, shapedefaults: { line: { color: 'red' } } }
            };
            lazy.newPlot('gd', [{ y: [1], marker: { showscale: false } }], { dragmode: 'pan', shapes: [], template, xaxis: axis });
            expect(calls).toEqual(['newPlot']);
        });

        it('keeps the components last that use the defaults of the others', async () => {
            registry.componentsRegistry.shapes = 5;
            await lazy.relayout('gd', { shapes: [{}] });
            expect(Object.keys(registry.componentsRegistry)).toEqual(['grid', 'shapes', 'legend', 'fx', 'modebar']);
        });

        it('knows all trace types that show a color bar by default', () => {
            const withColorbar = Object.keys(Registry.modules).filter((type) => Registry.modules[type]._module.attributes.showscale);
            expect(Object.keys(BY_TRACE_TYPE).filter((type) => BY_TRACE_TYPE[type] === 'colorbar')).toEqual(withColorbar.sort());
        });

        it('rejects when a trace fails to load, and can try again', async () => {
            const { bar } = loaders.traces;
            let fail = true;
            lazy = withLazyTraces(core, { ...loaders, traces: { ...loaders.traces, bar: () => (fail ? Promise.reject(new Error('offline')) : bar()) } }, { ...registry, apiMethodRegistry: { ...methods } });
            await expectAsync(lazy.newPlot('gd', [{ type: 'bar' }])).toBeRejectedWithError('offline');
            fail = false;
            await lazy.newPlot('gd', [{ type: 'bar' }]);
            expect(calls).toEqual(['load bar', 'register bar', 'newPlot']);
        });
    });

    describe('lib/index-lazy', () => {
        afterEach(destroyGraphDiv);

        it('has the API of lib/core, and loads the traces of a figure', async () => {
            expect(Object.keys(Plotly)).toEqual(Object.keys(CorePlotly));
            const gd = createGraphDiv();
            await Plotly.newPlot(gd, [{ type: 'pie', values: [1, 2] }], { width: 400, height: 300 });
            expect(gd.querySelectorAll('.pielayer .slice').length).toBe(2);
            await Plotly.react(gd, [{ type: 'bar', y: [1, 2, 3] }], { width: 400, height: 300 });
            expect(gd.querySelectorAll('.barlayer .point').length).toBe(3);
        });
    });

    it('loads a trace type that a button switches to', async () => {
        const gd = createGraphDiv();
        const buttons = [{ method: 'restyle', args: ['type', 'waterfall'], label: 'waterfall' }];
        await Plotly.newPlot(gd, [{ type: 'scatter', y: [1, 2] }], { updatemenus: [{ type: 'buttons', buttons }] });
        const drawn = new Promise((resolve) => gd.once('plotly_afterplot', resolve));
        gd.querySelector('.updatemenu-button').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await drawn;
        expect(gd._fullData[0].type).toBe('waterfall');
        expect(gd.querySelectorAll('.waterfalllayer .point').length).toBe(2);
        destroyGraphDiv();
    });

    it('draws a large splom without the shapes and images components', async () => {
        const gd = createGraphDiv();
        const { images, shapes } = Registry.componentsRegistry;
        delete Registry.componentsRegistry.images;
        delete Registry.componentsRegistry.shapes;
        try {
            const dimensions = Array.from({ length: 16 }, () => ({ values: [1, 2] }));
            await Plotly.newPlot(gd, [{ type: 'splom', dimensions }]);
            expect(gd._fullLayout._hasOnlyLargeSploms).toBe(true);
        } finally {
            Object.assign(Registry.componentsRegistry, { images, shapes });
            destroyGraphDiv();
        }
    });
});
