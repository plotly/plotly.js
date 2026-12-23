'use strict';

var constants = require('./constants');

var fontAttrs = require('../../plots/font_attributes');
const { templateFormatStringDescription } = require('../../plots/template_attributes');

var font = fontAttrs({
    editType: 'none',
    description: 'Sets the default hover label font used by all traces on the graph.'
});
font.family.dflt = constants.HOVERFONT;
font.size.dflt = constants.HOVERFONTSIZE;

const cardText = (description) => ({
    valType: 'string',
    dflt: '',
    editType: 'none',
    description: [
        description,
        'The template can use the same variables as the `hovertemplate` of the hovered trace.',
        templateFormatStringDescription()
    ].join(' ')
});

module.exports = {
    clickmode: {
        valType: 'flaglist',
        flags: ['event', 'select'],
        dflt: 'event',
        editType: 'plot',
        extras: ['none'],
        description: [
            'Determines the mode of single click interactions.',
            '*event* is the default value and emits the `plotly_click`',
            'event. In addition this mode emits the `plotly_selected` event',
            'in drag modes *lasso* and *select*, but with no event data attached',
            '(kept for compatibility reasons).',
            'The *select* flag enables selecting single',
            'data points via click. This mode also supports persistent selections,',
            'meaning that pressing Shift while clicking, adds to / subtracts from an',
            'existing selection. *select* with `hovermode`: *x* can be confusing, consider',
            'explicitly setting `hovermode`: *closest* when using this feature.',
            'Selection events are sent accordingly as long as *event* flag is set as well.',
            'When the *event* flag is missing, `plotly_click` and `plotly_selected`',
            'events are not fired.'
        ].join(' ')
    },
    dragmode: {
        valType: 'enumerated',
        values: [
            'zoom',
            'pan',
            'select',
            'lasso',
            'drawclosedpath',
            'drawopenpath',
            'drawline',
            'drawrect',
            'drawcircle',
            'orbit',
            'turntable',
            false
        ],
        dflt: 'zoom',
        editType: 'modebar',
        description: [
            'Determines the mode of drag interactions.',
            '*select* and *lasso* apply only to scatter traces with',
            'markers or text. *orbit* and *turntable* apply only to',
            '3D scenes.'
        ].join(' ')
    },
    hovermode: {
        valType: 'enumerated',
        values: ['x', 'y', 'closest', false, 'x unified', 'y unified'],
        dflt: 'closest',
        editType: 'modebar',
        description: [
            'Determines the mode of hover interactions.',
            'If *closest*, a single hoverlabel will appear',
            'for the *closest* point within the `hoverdistance`.',
            'If *x* (or *y*), multiple hoverlabels will appear for multiple points',
            'at the *closest* x- (or y-) coordinate within the `hoverdistance`,',
            'with the caveat that no more than one hoverlabel will appear per trace.',
            'If *x unified* (or *y unified*), a single hoverlabel will appear',
            'multiple points at the closest x- (or y-) coordinate within the `hoverdistance`',
            'with the caveat that no more than one hoverlabel will appear per trace.',
            'In this mode, spikelines are enabled by default perpendicular to the specified axis.',
            'If false, hover interactions are disabled.'
        ].join(' ')
    },
    hoversort: {
        valType: 'enumerated',
        values: ['trace', 'value descending', 'value ascending'],
        dflt: 'trace',
        editType: 'none',
        description: [
            'Determines the order of items shown in unified hover labels.',
            'If *trace*, items are sorted by trace index.',
            'If *value descending*, items are sorted by value from largest to smallest.',
            'If *value ascending*, items are sorted by value from smallest to largest.',
            'Only applies when `hovermode` is *x unified* or *y unified*.'
        ].join(' ')
    },
    hoversubplots: {
        valType: 'enumerated',
        values: ['single', 'overlaying', 'axis'],
        dflt: 'overlaying',
        editType: 'none',
        description: [
            'Determines expansion of hover effects to other subplots',
            'If *single* just the axis pair of the primary point is included without overlaying subplots.',
            'If *overlaying* all subplots using the main axis and occupying the same space are included.',
            'If *axis*, also include stacked subplots using the same axis',
            'when `hovermode` is set to *x*, *x unified*, *y* or *y unified*.',
        ].join(' ')
    },
    hoveranywhere: {
        valType: 'boolean',
        dflt: false,
        editType: 'none',
        description: [
            'If true, `plotly_hover` events will fire for any cursor position',
            'within the plot area, not just over traces.',
            'When the cursor is not over a trace, the event will have an empty `points` array',
            'but will include `xvals` and `yvals` with cursor coordinates in data space,',
            'and `xPixel` and `yPixel` with cursor coordinates in pixels,',
            'relative to the top-left corner of the graph div.',
            'A `plotly_unhover` event fires when the cursor leaves the plot area.'
        ].join(' ')
    },
    clickanywhere: {
        valType: 'boolean',
        dflt: false,
        editType: 'none',
        description: [
            'If true, `plotly_click` events will fire for any click position',
            'within the plot area, not just over traces.',
            'When clicking where there is no trace data, the event will have an empty `points` array',
            'but will include `xvals` and `yvals` with click coordinates in data space,',
            'and `xPixel` and `yPixel` with click coordinates in pixels,',
            'relative to the top-left corner of the graph div.'
        ].join(' ')
    },
    hoverdistance: {
        valType: 'integer',
        min: -1,
        dflt: 20,
        editType: 'none',
        description: [
            'Sets the default distance (in pixels) to look for data',
            'to add hover labels (-1 means no cutoff, 0 means no looking for data).',
            'This is only a real distance for hovering on point-like objects,',
            'like scatter points. For area-like objects (bars, scatter fills, etc)',
            'hovering is on inside the area and off outside, but these objects',
            'will not supersede hover on point-like objects in case of conflict.',
            'For hovermodes *x*, *y*, *x unified* and *y unified*',
            'on a category axis, only points that fall in the hovered category',
            'are shown in the hover label, regardless of this distance.'
        ].join(' ')
    },
    spikedistance: {
        valType: 'integer',
        min: -1,
        dflt: -1,
        editType: 'none',
        description: [
            'Sets the default distance (in pixels) to look for data to draw',
            'spikelines to (-1 means no cutoff, 0 means no looking for data).',
            'As with hoverdistance, distance does not apply to area-like objects.',
            'In addition, some objects can be hovered on but will not generate',
            'spikelines, such as scatter fills.'
        ].join(' ')
    },
    hoverlabel: {
        bgcolor: {
            valType: 'color',
            editType: 'none',
            description: [
                'Sets the background color of all hover labels on graph'
            ].join(' ')
        },
        bordercolor: {
            valType: 'color',
            editType: 'none',
            description: [
                'Sets the border color of all hover labels on graph.'
            ].join(' ')
        },
        font: font,
        grouptitlefont: fontAttrs({
            editType: 'none',
            description: [
                'Sets the font for group titles in hover (unified modes).',
                'Defaults to `hoverlabel.font`.'
            ].join(' ')
        }),
        align: {
            valType: 'enumerated',
            values: ['left', 'right', 'auto'],
            dflt: 'auto',
            editType: 'none',
            description: [
                'Sets the horizontal alignment of the text content within hover label box.',
                'Has an effect only if the hover label text spans two or more lines'
            ].join(' ')
        },
        namelength: {
            valType: 'integer',
            min: -1,
            dflt: 15,
            editType: 'none',
            description: [
                'Sets the default length (in number of characters) of the trace name in',
                'the hover labels for all traces. -1 shows the whole name',
                'regardless of length. 0-3 shows the first 0-3 characters, and',
                'an integer >3 will show the whole name if it is less than that',
                'many characters, but if it is longer, will truncate to',
                '`namelength - 3` characters and add an ellipsis.'
            ].join(' ')
        },
        card: {
            title: {
                text: cardText('Template for the title of the hover card. By default, the name of the point.'),
                editType: 'none'
            },
            subtitle: {
                text: cardText('Template for the line below the title of the hover card.'),
                editType: 'none'
            },
            rows: {
                _isLinkedToArray: 'row',
                visible: {
                    valType: 'boolean',
                    dflt: true,
                    editType: 'none',
                    description: 'Determines whether or not this row is visible.'
                },
                label: cardText('Template for the label of the row.'),
                value: cardText('Template for the value of the row.'),
                editType: 'none',
                description: [
                    'Replaces the rows of a hover card that shows a single point.',
                    'A unified card keeps one row for each point.'
                ].join(' ')
            },
            footer: {
                text: cardText('Template for the last line of the hover card, for example a source or a note.'),
                editType: 'none'
            },
            editType: 'none',
            description: 'Sets the content of the hover card. Has an effect only if `hoverlabel.renderer` is *html*.'
        },
        renderer: {
            valType: 'enumerated',
            values: ['classic', 'svg', 'html'],
            dflt: 'classic',
            editType: 'none',
            description: [
                'Prototype. Sets how hover labels are drawn.',
                'If *classic*, the labels keep their original style.',
                'If *svg*, each label is a neutral tag with a color key,',
                'and the *x unified* and *y unified* label is an animated card that highlights the hovered points.',
                'If *html*, the unified label and the label of a single point are an HTML card',
                'that can extend past the edge of the graph. Several labels at once are drawn as in *svg*.',
                'Style the card with the `hovercard` CSS classes, set its content with `hoverlabel.card`,',
                'or draw it with the `renderHoverCard` function in the config.',
                'Clicking the graph pins an *html* card, so that its text can be selected and its links clicked.'
            ].join(' ')
        },
        showarrow: {
            valType: 'boolean',
            dflt: true,
            editType: 'none',
            description: [
                'Sets whether or not to show the hover label arrow/triangle',
                'pointing to the data point.'
            ].join(' ')
        },

        editType: 'none'
    },
    selectdirection: {
        valType: 'enumerated',
        values: ['h', 'v', 'd', 'any'],
        dflt: 'any',
        description: [
            'When `dragmode` is set to *select*, this limits the selection of the drag to',
            'horizontal, vertical or diagonal. *h* only allows horizontal selection,',
            '*v* only vertical, *d* only diagonal and *any* sets no limit.'
        ].join(' '),
        editType: 'none'
    }
};
