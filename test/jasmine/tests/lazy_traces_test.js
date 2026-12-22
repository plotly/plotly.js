const Plotly = require('../../../lib/index-lazy');
const CorePlotly = require('../../../lib/core');
const { withLazyTraces } = require('../../../src/lazy_traces');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');

describe('Lazy traces', () => {
    describe('withLazyTraces', () => {
        let api, calls, core, loaders, lazy, methods;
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
            api = { ...methods };
            const loader = (name) => () => {
                calls.push('load ' + name);
                return Promise.resolve({ default: name });
            };
            loaders = { traces: { bar: loader('bar'), pie: loader('pie') }, calendars: loader('calendars') };
            lazy = withLazyTraces(core, loaders, api);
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

        it('rejects when a trace fails to load, and can try again', async () => {
            const { bar } = loaders.traces;
            let fail = true;
            lazy = withLazyTraces(core, { ...loaders, traces: { bar: () => (fail ? Promise.reject(new Error('offline')) : bar()) } }, { ...methods });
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
});
