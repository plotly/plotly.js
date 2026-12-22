const Plotly = require('../../../lib/index');
const Drawing = require('../../../src/components/drawing');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');

/** Run `fn` and count the layouts that it forces: the times it reads a size after it changed the page. */
async function countForcedLayouts(fn) {
    const observer = new MutationObserver(() => {
        changed = true;
    });
    let changed = true;
    let count = 0;
    observer.observe(document, { attributes: true, characterData: true, childList: true, subtree: true });
    const spy = spyOn(Element.prototype, 'getBoundingClientRect').and.callFake(function() {
        changed = observer.takeRecords().length > 0 || changed;
        if(changed) count++;
        changed = false;
        return spy.and.originalFn.call(this);
    });
    await fn();
    observer.disconnect();
    return count;
}

describe('Label measurements', () => {
    const N = 300;
    const range = Array.from({ length: N }, (_, i) => i);
    let gd;
    beforeEach(() => {
        gd = createGraphDiv();
        Drawing.savedBBoxes = {};
    });
    afterEach(destroyGraphDiv);

    const bar = { type: 'bar', y: range.map((i) => 1 + (i % 7)), text: range.map((i) => 'bar ' + i) };
    const tree = { labels: range.map((i) => 'node ' + i), parents: range.map((i) => (i ? 'node ' + Math.floor((i - 1) / 8) : '')) };
    [
        ['bars with labels inside', { ...bar, textposition: 'inside' }],
        ['bars with labels outside', { ...bar, textposition: 'outside' }],
        ['bars with automatic labels', { ...bar, textposition: 'auto' }],
        ['sunburst', { type: 'sunburst', ...tree }],
        ['treemap', { type: 'treemap', ...tree }],
        ['icicle', { type: 'icicle', ...tree }]
    ].forEach(([name, trace]) => {
        it(`does not need a layout for each label of ${name}`, async () => {
            const count = await countForcedLayouts(() => Plotly.newPlot(gd, [trace], { width: 900, height: 500 }));
            expect(gd.querySelectorAll('.bartext, .slicetext text').length).toBeGreaterThan(N / 3);
            expect(count).toBeLessThan(60);
        });
    });

    it('gets the same sizes in a batch as one at a time', async () => {
        const text = ['short', 'a longer label', 'two<br>lines', '<b>bold</b> x<sub>2</sub>', 'short'];
        await Plotly.newPlot(gd, [{ type: 'bar', y: [1, 2, 3, 4, 5], text, textposition: 'inside' }]);
        const nodes = [...gd.querySelectorAll('.bartext')];
        Drawing.savedBBoxes = {};
        const single = nodes.map((node) => Drawing.bBox(node));
        Drawing.savedBBoxes = {};
        Drawing.bBoxes(nodes);
        expect(Object.keys(Drawing.savedBBoxes).length).toBe(4);
        expect(nodes.map((node) => Drawing.bBox(node))).toEqual(single);
        expect(new Set(single.map((box) => box.height)).size).toBeGreaterThan(1);
    });

    it('does not measure a label again for another color', async () => {
        await Plotly.newPlot(gd, [{ ...bar, y: [1, 2], text: ['same', 'same'], textposition: 'inside', textfont: { color: ['red', 'blue'] } }]);
        expect(Object.keys(Drawing.savedBBoxes).filter((key) => key.startsWith('same')).length).toBe(1);
    });
});
