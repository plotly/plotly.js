const Plotly = require('../../../lib/index');
const interaction = require('../../../src/interaction');
const parts = require('../../../src/interaction_parts');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');

describe('Interaction that loads after the first draw', () => {
    let gd, finishLoad, loads;

    beforeEach(() => {
        gd = createGraphDiv();
        loads = 0;
        interaction.setLoader(() => {
            loads++;
            return new Promise((resolve) => {
                finishLoad = () => resolve({ default: parts });
            });
        });
    });
    afterEach(() => {
        interaction.setParts(parts);
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    const figure = () => [[{ y: [1, 3, 2] }], { width: 400, height: 300, margin: { l: 0, r: 0, t: 0, b: 0 } }];
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    const count = (selector) => gd.querySelectorAll(selector).length;

    it('draws first, and then waits for the interaction', async () => {
        const events = [];
        const plot = Plotly.newPlot(gd, ...figure()).then(() => events.push('done'));
        gd.on('plotly_afterplot', () => events.push('afterplot'));
        await tick();

        expect(count('.scatterlayer .point')).toBe(3);
        expect(count('.nsewdrag')).toBe(0);
        expect(count('.modebar-btn')).toBe(0);
        expect(events).toEqual([]);

        finishLoad();
        await plot;
        expect(count('.nsewdrag')).toBe(1);
        expect(count('.modebar-btn')).toBeGreaterThan(3);
        expect(events).toEqual(['afterplot', 'done']);
    });

    it('loads once, and draws later plots at once', async () => {
        const plots = [Plotly.newPlot(gd, ...figure()), Plotly.react(gd, ...figure())];
        finishLoad();
        await Promise.all(plots);
        expect(loads).toBe(1);

        Plotly.newPlot(gd, ...figure());
        expect(count('.nsewdrag')).toBe(1);
        expect(loads).toBe(1);
    });

    it('runs a hover call that came before the load', async () => {
        const plot = Plotly.newPlot(gd, ...figure());
        Plotly.Fx.hover(gd, { xval: 1, yval: 3 }, 'xy');
        finishLoad();
        await plot;
        await tick();
        expect(gd._hoverdata[0].pointNumber).toBe(1);
        expect(count('.hovertext')).toBe(1);
    });

    it('uses the dragmode that a relayout call set before the load', async () => {
        const plot = Plotly.newPlot(gd, ...figure());
        Plotly.relayout(gd, 'dragmode', 'pan');
        finishLoad();
        await plot;
        expect(gd.querySelector('.modebar-btn.active').dataset.val).toBe('pan');
        expect(gd.querySelector('.draglayer').classList).toContain('cursor-move');
    });

    it('stops quietly when the plot is gone before the load', async () => {
        const plot = Plotly.newPlot(gd, ...figure());
        await tick();
        Plotly.purge(gd);
        finishLoad();
        expect(await plot).toBe(gd);
        expect(count('.nsewdrag')).toBe(0);

        // as with React in development, which removes a component and adds it again
        await Plotly.newPlot(gd, ...figure());
        expect(count('.nsewdrag')).toBe(1);
    });
});
