const Plotly = require('../../../lib/index');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');

const x = [1, 2, 3, 4, 5];
const otherY = [4, 2, 3, 6, 5];
const TRACES = {
    scatter: { type: 'scatter', mode: 'markers+text', x, y: [3, 1, 2, 5, 4], text: ['a', 'b', 'c', 'd', 'e'] },
    'scatter with styles': {
        type: 'scatter',
        mode: 'markers',
        x,
        y: [3, 1, 2, 5, 4],
        marker: { color: x, size: 20 },
        selected: { marker: { color: 'red', size: 30 } },
        unselected: { marker: { opacity: 0.5 } }
    },
    bar: { type: 'bar', x, y: [3, 1, 2, 5, 4], text: ['a', 'b', 'c', 'd', 'e'] },
    '@gl scattergl': { type: 'scattergl', mode: 'markers+text', x, y: [3, 1, 2, 5, 4], text: ['a', 'b', 'c', 'd', 'e'] },
    '@gl scattergl with styles': {
        type: 'scattergl',
        mode: 'markers+lines',
        x,
        y: [3, 1, 2, 5, 4],
        marker: { color: x, size: 20, symbol: 'square' },
        selected: { marker: { color: 'red', size: 30 } },
        unselected: { marker: { opacity: 0.5 } }
    }
};
const layout = { width: 500, height: 400, dragmode: 'select' };

describe('A new selectedpoints', () => {
    let gd;
    beforeEach(() => {
        gd = createGraphDiv();
    });
    afterEach(destroyGraphDiv);

    // Two traces with their own selection. They share the data arrays, or Plotly.react would see new data.
    const figure = (trace, selections) => ({
        data: selections.map((selectedpoints, i) => ({ ...trace, y: i ? otherY : trace.y, selectedpoints })),
        layout: { ...layout }
    });

    const look = () => ({
        points: [...gd.querySelectorAll('.point, .point path, .textpoint text, .point text')].map((node) => {
            const { opacity, fill, fillOpacity } = getComputedStyle(node);
            return [opacity, fill, fillOpacity, node.getAttribute('d')].join(' ');
        }),
        canvases: [...gd.querySelectorAll('canvas')].map((canvas) => canvas.toDataURL())
    });

    async function expectSameAsNewPlot(trace, selections) {
        const updated = look();
        const { data, layout } = figure(trace, selections);
        await Plotly.newPlot(gd, data, layout);
        const fresh = look();
        expect(updated.points).toEqual(fresh.points);
        expect(updated.canvases.length).toBe(fresh.canvases.length);
        updated.canvases.forEach((url, i) => expect(url === fresh.canvases[i]).toBe(true, `canvas ${i}`));
    }

    const APIS = {
        restyle: (trace, selections) => Plotly.restyle(gd, { selectedpoints: selections }),
        update: (trace, selections) => Plotly.update(gd, { selectedpoints: selections }, { 'title.text': '' }),
        react: (trace, selections) => {
            const { data, layout } = figure(trace, selections);
            return Plotly.react(gd, data, layout);
        }
    };
    // from no selection, to some points, to others, to an empty selection, to none
    const STEPS = [
        [[1, 3], null],
        [[0, 3, 4], [2]],
        [[], [2]],
        [null, [0, 1]],
        [null, null]
    ];

    for (const [name, trace] of Object.entries(TRACES)) {
        for (const [api, apply] of Object.entries(APIS)) {
            it(`looks as in a new plot, without a new calc - ${name}, ${api}`, async () => {
                for (let k = 0; k < STEPS.length; k++) {
                    const { data, layout } = figure(trace, k ? STEPS[k - 1] : [null, null]);
                    await Plotly.newPlot(gd, data, layout);
                    const { calcdata } = gd;
                    await apply(trace, STEPS[k]);
                    expect(gd.calcdata).toBe(calcdata, `step ${k}`);
                    await expectSameAsNewPlot(trace, STEPS[k]);
                }
            });
        }

        it(`goes with other changes in one call - ${name}`, async () => {
            const { data, layout } = figure(trace, [[1], null]);
            await Plotly.newPlot(gd, data, layout);
            await Plotly.update(gd, { selectedpoints: [[2], [0]] }, { 'margin.l': 120 });
            const updated = look();
            const next = figure(trace, [[2], [0]]);
            await Plotly.newPlot(gd, next.data, { ...next.layout, margin: { l: 120 } });
            expect(updated.points).toEqual(look().points);
            updated.canvases.forEach((url, i) => expect(url === look().canvases[i]).toBe(true, `canvas ${i}`));
        });
    }

    it('@gl works in scattergl when the plot was drawn without a selection', async () => {
        const trace = TRACES['@gl scattergl'];
        const { data } = figure(trace, [null, null]);
        await Plotly.newPlot(gd, data, { ...layout, dragmode: 'zoom' });
        await Plotly.restyle(gd, { selectedpoints: [[1], [2]] });
        await expectSameAsNewPlot(trace, [[1], [2]]);
    });

    it('@gl can be a typed array in scattergl', async () => {
        const trace = TRACES['@gl scattergl'];
        const { data } = figure(trace, [new Int32Array([1, 2]), new Int32Array([0])]);
        await Plotly.newPlot(gd, data, { ...layout });
        await expectSameAsNewPlot(trace, [[1, 2], [0]]);
    });
});
