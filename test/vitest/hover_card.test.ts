import { describe, expect, vi } from 'vitest';
import Plotly from '../../lib/index';
import Fx from '../../src/components/fx';
import svgTextUtils from '../../src/lib/svg_text_utils';
import type { GraphDiv } from '../../src/types';
import { test } from './fixtures';

const geometry = { width: 500, height: 400, margin: { l: 50, r: 50, t: 50, b: 50 } };
// `hoverinfo` asks for the name, which a graph with one trace leaves out
const bar = { type: 'bar', x: ['a', 'b'], y: [1, 2], name: 'Sales', hoverinfo: 'x+y+name', customdata: ['one', 'two'] };

function plot(gd: GraphDiv, data: any[], layout: any = {}, config: any = {}) {
    const { hoverlabel, ...rest } = layout;
    return Plotly.newPlot(
        gd,
        data,
        { ...geometry, showlegend: false, ...rest, hoverlabel: { renderer: 'html', ...hoverlabel } } as any,
        config
    );
}

function hover(gd: GraphDiv, pointNumber = 1) {
    (Plotly as any).Fx.hover(gd, [{ curveNumber: 0, pointNumber }]);
}

function getCard(gd: GraphDiv): HTMLElement {
    const card = gd.querySelector<HTMLElement>('.hovercard');
    if (!card) throw new Error('No hover card');
    return card;
}

function getTexts(gd: GraphDiv, name: string) {
    return [...getCard(gd).querySelectorAll(`.hovercard-${name}`)].map((node) => node.textContent);
}

describe('HTML hover card', () => {
    test('shows a single point and still emits plotly_hover', async ({ gd }) => {
        await plot(gd, [bar]);
        const onHover = vi.fn();
        gd.on('plotly_hover', onHover);
        const { left, top } = gd.getBoundingClientRect();
        const target = gd.querySelector('.nsewdrag')!;
        target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: left + 350, clientY: top + 250 }));

        await expect.poll(() => onHover.mock.calls.length).toBe(1);
        expect(getTexts(gd, 'title')).toEqual(['b']);
        expect(getTexts(gd, 'name')).toEqual(['Sales']);
        expect(getTexts(gd, 'value')).toEqual(['2']);
    });

    test('keeps separate labels for a box', async ({ gd }) => {
        await plot(gd, [{ type: 'box', y: [1, 3, 4, 5, 6, 7, 12] }]);
        (Plotly as any).Fx.hover(gd, { xval: 0, yval: 5 }, 'xy');

        expect(gd.querySelectorAll('.hovertext').length).toBe(5);
        expect(gd.querySelector('.hovercard')).toBeNull();
    });

    test('fills the templates of hoverlabel.card', async ({ gd }) => {
        const card = {
            title: { text: 'Shop %{x}' },
            subtitle: { text: 'Trial' },
            rows: [
                { label: 'Total', value: '%{y:.1f} t' },
                { label: 'Group', value: '%{customdata}' },
                { visible: false, label: 'Hidden' }
            ],
            footer: { text: '<b>Source</b> me <img src="x">' }
        };
        await plot(gd, [bar], { hoverlabel: { card } });
        hover(gd);

        expect(getTexts(gd, 'title')).toEqual(['Shop b']);
        expect(getTexts(gd, 'subtitle')).toEqual(['Trial']);
        expect(getTexts(gd, 'name')).toEqual(['Total', 'Group']);
        expect(getTexts(gd, 'value')).toEqual(['2.0 t', 'two']);
        expect(getCard(gd).querySelector('img')).toBeNull();
        expect(getCard(gd).querySelector('.hovercard-footer b')!.textContent).toBe('Source');
    });

    test('lets a single class in the page override the defaults, but not a universal reset', async ({ gd }) => {
        const style = document.createElement('style');
        style.textContent = '* { padding: 0; } .hovercard { background: rgb(1, 2, 3); } .custom { margin: 7px; }';
        document.head.append(style);
        const renderHoverCard = (card: HTMLElement) => {
            const element = document.createElement('div');
            element.className = 'custom';
            card.append(element);
        };
        await plot(gd, [bar], {}, { renderHoverCard });
        hover(gd);

        const { backgroundColor, paddingLeft } = getComputedStyle(getCard(gd));
        expect(backgroundColor).toBe('rgb(1, 2, 3)');
        expect(paddingLeft).toBe('12px');
        expect(getComputedStyle(gd.querySelector('.custom')!).marginLeft).toBe('7px');
        style.remove();
    });

    test('passes the points and the standard content to renderHoverCard', async ({ gd }) => {
        const renderHoverCard = vi.fn();
        await plot(gd, [bar], {}, { renderHoverCard });
        hover(gd);

        expect(renderHoverCard).toHaveBeenCalledTimes(1);
        const [card, data] = renderHoverCard.mock.calls[0];
        expect(card).toBe(getCard(gd));
        expect(data.title).toBe('b');
        expect(data.points[0].customdata).toBe('two');
        expect(data.rows[0]).toMatchObject({ name: 'Sales', value: '2' });

        // The same point after an update can hold new data
        await Plotly.restyle(gd, { customdata: [['one', 'new']] } as any);
        hover(gd);
        // Hover events less than 50 ms apart are throttled
        await expect.poll(() => renderHoverCard.mock.lastCall![1].points[0].customdata).toBe('new');
    });

    test('hides when the pointer leaves, unless a click pinned the card', async ({ gd }) => {
        await plot(gd, [bar]);
        const target = gd.querySelector('.nsewdrag')!;
        hover(gd);
        (Fx as any).click(gd, { target });
        (Fx as any).unhover(gd);
        expect(getCard(gd).style.opacity).toBe('1');

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(getCard(gd).style.opacity).toBe('0');
    });
});

describe('sanitizeHTML', () => {
    test('ends the style of a tag at its closing tag', () => {
        expect((svgTextUtils as any).sanitizeHTML('<b>a <i>b</i> c</b> d')).toBe('<b>a <i>b</i> c</b> d');
    });
});
