'use strict';

var d3Force = require('d3-force');
var interpolateNumber = require('d3-interpolate').interpolateNumber;
var d3 = require('@plotly/d3');
var d3Sankey = require('@plotly/d3-sankey');
var d3SankeyCircular = require('@plotly/d3-sankey-circular');

var c = require('./constants');
var Color = require('../../components/color');
var Drawing = require('../../components/drawing');
var Lib = require('../../lib');
var strTranslate = Lib.strTranslate;
var strRotate = Lib.strRotate;
var gup = require('../../lib/gup');
var keyFun = gup.keyFun;
var repeat = gup.repeat;
var unwrap = gup.unwrap;
var svgTextUtils = require('../../lib/svg_text_utils');

var Registry = require('../../registry');

var alignmentConstants = require('../../constants/alignment');
var CAP_SHIFT = alignmentConstants.CAP_SHIFT;
var LINE_SPACING = alignmentConstants.LINE_SPACING;
var TEXTPAD = 3;

// view models

function sankeyModel(layout, d, traceIndex) {
    var calcData = unwrap(d);
    var trace = calcData.trace;
    var domain = trace.domain;
    var horizontal = trace.orientation === 'h';
    // reversed flips the source side along the flow axis: horizontal -> sources on the
    // right (flow leftward), vertical -> sources at the bottom (flow upward).
    var reversed = trace.direction === 'reversed';
    var nodePad = trace.node.pad;
    var nodeThickness = trace.node.thickness;
    var nodeAlign = {
        justify: d3Sankey.sankeyJustify,
        left: d3Sankey.sankeyLeft,
        right: d3Sankey.sankeyRight,
        center: d3Sankey.sankeyCenter
    }[trace.node.align];

    var width = layout.width * (domain.x[1] - domain.x[0]);
    var height = layout.height * (domain.y[1] - domain.y[0]);

    var nodes = calcData._nodes;
    var links = calcData._links;
    var circular = calcData.circular;

    // Select Sankey generator
    var sankey;
    if(circular) {
        sankey = d3SankeyCircular
            .sankeyCircular()
            .circularLinkGap(0);
    } else {
        sankey = d3Sankey.sankey();
    }

    sankey
      .iterations(c.sankeyIterations)
      .size(horizontal ? [width, height] : [height, width])
      .nodeWidth(nodeThickness)
      .nodePadding(nodePad)
      .nodeId(function(d) {
          return d.pointNumber;
      })
      .nodeAlign(nodeAlign)
      .nodes(nodes)
      .links(links);

    function applyInputSort(type) {
        if (trace[type].sort === 'input') {
            if (circular) {
                Lib.warn(
                    `Circular Sankey diagrams do not support the "input" ${type}.sort mode; falling back to the default sort.`
                );
            } else {
                // Passing null maintains the input order
                sankey[`${type}Sort`](null);
            }
        }
    }
    applyInputSort('link');
    applyInputSort('node');

    // d3-sankey throws on an empty graph
    const graph = nodes.length ? sankey() : { nodes: [], links: [] };

    if(sankey.nodePadding() < nodePad) {
        Lib.warn('node.pad was reduced to ', sankey.nodePadding(), ' to fit within the figure.');
    }

    // Counters for nested loops
    var i, j, k;

    // Create transient nodes for animations
    for(var nodePointNumber in calcData._groupLookup) {
        var groupIndex = parseInt(calcData._groupLookup[nodePointNumber]);

        // Find node representing groupIndex
        var groupingNode;

        for(i = 0; i < graph.nodes.length; i++) {
            if(graph.nodes[i].pointNumber === groupIndex) {
                groupingNode = graph.nodes[i];
                break;
            }
        }
        // If groupinNode is undefined, no links are targeting this group
        if(!groupingNode) continue;

        var child = {
            pointNumber: parseInt(nodePointNumber),
            x0: groupingNode.x0,
            x1: groupingNode.x1,
            y0: groupingNode.y0,
            y1: groupingNode.y1,
            partOfGroup: true,
            sourceLinks: [],
            targetLinks: []
        };

        graph.nodes.unshift(child);
        groupingNode.childrenNodes.unshift(child);
    }

    function computeLinkConcentrations() {
        for(i = 0; i < graph.nodes.length; i++) {
            var node = graph.nodes[i];
            // Links connecting the same two nodes are part of a flow
            var flows = {};
            var flowKey;
            var link;
            for(j = 0; j < node.targetLinks.length; j++) {
                link = node.targetLinks[j];
                flowKey = link.source.pointNumber + ':' + link.target.pointNumber;
                if(!flows.hasOwnProperty(flowKey)) flows[flowKey] = [];
                flows[flowKey].push(link);
            }

            // Compute statistics for each flow
            var keys = Object.keys(flows);
            for(j = 0; j < keys.length; j++) {
                flowKey = keys[j];
                var flowLinks = flows[flowKey];

                // Find the total size of the flow and total size per label
                var total = 0;
                var totalPerLabel = {};
                for(k = 0; k < flowLinks.length; k++) {
                    link = flowLinks[k];
                    if(!totalPerLabel[link.label]) totalPerLabel[link.label] = 0;
                    totalPerLabel[link.label] += link.value;
                    total += link.value;
                }

                // Find the ratio of the link's value and the size of the flow
                for(k = 0; k < flowLinks.length; k++) {
                    link = flowLinks[k];
                    link.flow = {
                        value: total,
                        labelConcentration: totalPerLabel[link.label] / total,
                        concentration: link.value / total,
                        links: flowLinks
                    };
                    if(link.concentrationscale) {
                        link.color = link.concentrationscale(link.flow.labelConcentration);
                    }
                }
            }

            // Gather statistics of all links at current node
            var totalOutflow = 0;
            for(j = 0; j < node.sourceLinks.length; j++) {
                totalOutflow += node.sourceLinks[j].value;
            }
            for(j = 0; j < node.sourceLinks.length; j++) {
                link = node.sourceLinks[j];
                link.concentrationOut = link.value / totalOutflow;
            }

            var totalInflow = 0;
            for(j = 0; j < node.targetLinks.length; j++) {
                totalInflow += node.targetLinks[j].value;
            }

            for(j = 0; j < node.targetLinks.length; j++) {
                link = node.targetLinks[j];
                link.concenrationIn = link.value / totalInflow;
            }
        }
    }
    computeLinkConcentrations();

    // Push any overlapping nodes down.
    function resolveCollisionsTopToBottom(columns) {
        columns.forEach(function(nodes) {
            var node;
            var dy;
            var y = 0;
            var n = nodes.length;
            var i;
            nodes.sort(function(a, b) {
                return a.y0 - b.y0;
            });
            for(i = 0; i < n; ++i) {
                node = nodes[i];
                if(node.y0 >= y) {
                    // No overlap
                } else {
                    dy = (y - node.y0);
                    if(dy > 1e-6) node.y0 += dy, node.y1 += dy;
                }
                y = node.y1 + nodePad;
            }
        });
    }

    // Length of the plot area across the flow axis, which bounds node y0/y1
    const crossExtent = horizontal ? height : width;

    // Push any overlapping nodes up, bounded by the end of the cross axis.
    // resolveCollisionsTopToBottom only moves nodes down, so a column near the end edge
    // can leave the plot area. @plotly/d3-sankey bounds its own collision pass on both edges.
    // Nodes that already fit do not move.
    function resolveCollisionsBottomToTop(columns) {
        columns.forEach((nodes) => {
            nodes.sort((a, b) => a.y0 - b.y0);
            let y = crossExtent;
            for (let i = nodes.length - 1; i >= 0; --i) {
                const node = nodes[i];
                const dy = node.y1 - y;
                if (dy > 1e-6) {
                    node.y0 -= dy;
                    node.y1 -= dy;
                }
                y = node.y0 - nodePad;
            }
        });
    }

    // Group nodes into columns based on their x position
    function snapToColumns(nodes) {
        // Sort nodes by x position
        var orderedNodes = nodes.map(function(n, i) {
            return {
                x0: n.x0,
                index: i
            };
        })
        .sort(function(a, b) {
            return a.x0 - b.x0;
        });

        var columns = [];
        var colNumber = -1;
        var colX; // Position of column
        var lastX = -Infinity; // Position of last node
        var dx;
        for(i = 0; i < orderedNodes.length; i++) {
            var node = nodes[orderedNodes[i].index];
            // If the node does not overlap with the last one
            if(node.x0 > lastX + nodeThickness) {
                // Start a new column
                colNumber += 1;
                colX = node.x0;
            }
            lastX = node.x0;

            // Add node to its associated column
            if(!columns[colNumber]) columns[colNumber] = [];
            columns[colNumber].push(node);

            // Change node's x position to align it with its column
            dx = colX - node.x0;
            node.x0 += dx, node.x1 += dx;
        }
        return columns;
    }

    // Force node position
    if(trace.node.x.length && trace.node.y.length) {
        // graph.nodes omits unlinked nodes and may have transient group
        // children unshifted to its front, so its order does not match
        // trace.node.x/y. Index the explicit positions by each node's
        // original pointNumber rather than by array position.
        for(i = 0; i < graph.nodes.length; i++) {
            var forcedNode = graph.nodes[i];
            if(forcedNode.partOfGroup) continue;

            var p = forcedNode.pointNumber;
            if (trace.node.x[p] && trace.node.y[p]) {
                const pos = horizontal
                    ? [trace.node.x[p] * width, trace.node.y[p] * height]
                    : [trace.node.x[p] * height, trace.node.y[p] * width];
                forcedNode.x0 = pos[0] - nodeThickness / 2;
                forcedNode.x1 = pos[0] + nodeThickness / 2;

                var nodeHeight = forcedNode.y1 - forcedNode.y0;
                // trace.node.y positions the node center, so a value near 1 would put
                // half the node outside the plot area. If the node is longer than the
                // cross axis, the bounds invert and Lib.constrain pins the node to the start edge.
                const center = Lib.constrain(pos[1], nodeHeight / 2, crossExtent - nodeHeight / 2);
                forcedNode.y0 = center - nodeHeight / 2;
                forcedNode.y1 = center + nodeHeight / 2;
            }
        }
        if(trace.arrangement === 'snap') {
            nodes = graph.nodes;
            var columns = snapToColumns(nodes);
            resolveCollisionsTopToBottom(columns);
            resolveCollisionsBottomToTop(columns);
        }
        // Update links
        sankey.update(graph);
    }


    return {
        circular: circular,
        key: traceIndex,
        trace: trace,
        guid: Lib.randstr(),
        horizontal: horizontal,
        reversed: reversed,
        width: width,
        height: height,
        nodePad: trace.node.pad,
        nodeLineColor: trace.node.line.color,
        nodeLineWidth: trace.node.line.width,
        linkLineColor: trace.link.line.color,
        linkLineWidth: trace.link.line.width,
        linkArrowLength: trace.link.arrowlen,
        valueFormat: trace.valueformat,
        valueSuffix: trace.valuesuffix,
        textFont: trace.textfont,
        translateX: domain.x[0] * layout.width + layout.margin.l,
        translateY: layout.height - domain.y[1] * layout.height + layout.margin.t,
        dragParallel: horizontal ? height : width,
        dragPerpendicular: horizontal ? width : height,
        arrangement: trace.arrangement,
        sankey: sankey,
        graph: graph,
        forceLayouts: {},
        interactionState: {
            dragInProgress: false,
            hovered: false
        }
    };
}

function linkModel(d, l, i) {
    var basicKey = l.source.label + '|' + l.target.label;
    var key = basicKey + '__' + i;

    // for event data
    l.trace = d.trace;
    l.curveNumber = d.trace.index;

    return {
        circular: d.circular,
        key: key,
        traceId: d.key,
        pointNumber: l.pointNumber,
        link: l,
        rgb: Color.rgb(l.color),
        alpha: Color.parse(l.color).alpha,
        hoverRgb: Color.rgb(l.hovercolor),
        hoverAlpha: Color.parse(l.hovercolor).alpha,
        linkPath: linkPath,
        linkLineColor: d.linkLineColor,
        linkLineWidth: d.linkLineWidth,
        linkArrowLength: d.linkArrowLength,
        valueFormat: d.valueFormat,
        valueSuffix: d.valueSuffix,
        sankey: d.sankey,
        parent: d,
        interactionState: d.interactionState,
        flow: l.flow
    };
}

// The link paths and their permanent labels are two joins over the same links,
// so the models are built once per draw and shared between both selections.
function linkModels(d) {
    if(!d._linkModels) {
        d._linkModels = d.graph.links
            .filter((l) => l.value)
            .map((l, i) => linkModel(d, l, i));
    }
    return d._linkModels;
}

function createCircularClosedPathString(link, arrowLen) {
    // Using coordinates computed by d3-sankey-circular
    var pathString = '';
    var offset = link.width / 2;
    var coords = link.circularPathData;
    var isSourceBeforeTarget = coords.sourceX + coords.verticalBuffer < coords.targetX;
    var isPathOverlapped = (coords.rightFullExtent - coords.rightLargeArcRadius - arrowLen) <= (coords.leftFullExtent - offset)
     var diff = Math.abs(coords.rightFullExtent- coords.leftFullExtent - offset) < offset ;
    if (link.circularLinkType === 'top') {
        pathString =
            // start at the left of the target node
            'M ' +
            (coords.targetX - arrowLen) + ' ' + (coords.targetY + offset) + ' ' +
            'L ' +
            (coords.rightInnerExtent - arrowLen) + ' ' + (coords.targetY + offset) +
            'A ' +
            (coords.rightLargeArcRadius + offset) + ' ' + (coords.rightSmallArcRadius + offset) + ' 0 0 1 ' +
            (coords.rightFullExtent - offset - arrowLen) + ' ' + (coords.targetY - coords.rightSmallArcRadius) +
            'L ' + (coords.rightFullExtent - offset - arrowLen) + ' ' + coords.verticalRightInnerExtent;

        if (isSourceBeforeTarget && isPathOverlapped) {
            pathString += ' A ' +
                (coords.rightLargeArcRadius + offset) + ' ' + (coords.rightLargeArcRadius + offset) + ' 0 0 1 ' +
                (coords.rightFullExtent + offset - arrowLen - (coords.rightLargeArcRadius - offset)) + ' ' +
                (coords.verticalRightInnerExtent - (coords.rightLargeArcRadius + offset)) +
                ' L ' +
                (coords.rightFullExtent + offset - (coords.rightLargeArcRadius - offset) - arrowLen) + ' ' +
                (coords.verticalRightInnerExtent - (coords.rightLargeArcRadius + offset)) +
                ' A ' +
                (coords.leftLargeArcRadius + offset) + ' ' + (coords.leftLargeArcRadius + offset) + ' 0 0 1 ' +
                (coords.leftFullExtent + offset) + ' ' + coords.verticalRightInnerExtent;  
        } else if (isSourceBeforeTarget) {
            pathString += ' A ' +
                (coords.rightLargeArcRadius - offset) + ' ' + (coords.rightLargeArcRadius - offset) + ' 0 0 0 ' +
                (coords.rightFullExtent - offset - arrowLen - (coords.rightLargeArcRadius - offset)) + ' ' +
                (coords.verticalRightInnerExtent - (coords.rightLargeArcRadius - offset)) +
                ' L ' +
                (coords.leftFullExtent + offset + (coords.rightLargeArcRadius - offset)) + ' ' +
                (coords.verticalRightInnerExtent - (coords.rightLargeArcRadius - offset)) +
                ' A ' +
                (coords.leftLargeArcRadius - offset) + ' ' + (coords.leftLargeArcRadius - offset) + ' 0 0 0 ' +
                (coords.leftFullExtent + offset) + ' ' + coords.verticalLeftInnerExtent;
        } else {
            pathString += ' A ' +
                (coords.rightLargeArcRadius + offset) + ' ' + (coords.rightLargeArcRadius + offset) + ' 0 0 1 ' +
                (coords.rightInnerExtent - arrowLen) + ' ' + (coords.verticalFullExtent - offset) +
                ' L ' +
                coords.leftInnerExtent + ' ' + (coords.verticalFullExtent - offset) +
                ' A ' +
                (coords.leftLargeArcRadius + offset) + ' ' + (coords.leftLargeArcRadius + offset) + ' 0 0 1 ' +
                (coords.leftFullExtent + offset) + ' ' + coords.verticalLeftInnerExtent;
        }

        pathString += ' L ' +
            (coords.leftFullExtent + offset) + ' ' + (coords.sourceY - coords.leftSmallArcRadius) +
            ' A ' +
            (coords.leftLargeArcRadius + offset) + ' ' + (coords.leftSmallArcRadius + offset) + ' 0 0 1 ' +
            coords.leftInnerExtent + ' ' + (coords.sourceY + offset) +
            ' L ' +
            coords.sourceX + ' ' + (coords.sourceY + offset) +

            // Walking back
            ' L ' +
            coords.sourceX + ' ' + (coords.sourceY - offset) +
            ' L ' +
            coords.leftInnerExtent + ' ' + (coords.sourceY - offset) +
            ' A ' +
            (coords.leftLargeArcRadius - offset) + ' ' + (coords.leftSmallArcRadius - offset) + ' 0 0 0 ' +
            (coords.leftFullExtent - offset) + ' ' + (coords.sourceY - coords.leftSmallArcRadius) +
            ' L ' +
            (coords.leftFullExtent - offset) + ' ' + coords.verticalLeftInnerExtent;

        if (isSourceBeforeTarget && isPathOverlapped) {
            pathString += ' A ' +
                (coords.leftLargeArcRadius + offset) + ' ' + (coords.leftSmallArcRadius + offset) + ' 0 0 0 ' +
                (coords.leftFullExtent - offset) + ' ' + (coords.verticalFullExtent + offset) +
                'L' + (coords.rightFullExtent + offset - arrowLen) + ' ' + (coords.verticalFullExtent + offset) +
                ' A ' +
                (coords.leftLargeArcRadius + offset) + ' ' + (coords.leftSmallArcRadius + offset) + ' 0 0 0 ' +
                (coords.rightFullExtent + offset - arrowLen) + ' ' + coords.verticalRightInnerExtent;
        } else if (isSourceBeforeTarget) {
            pathString += ' A ' +
                (coords.leftLargeArcRadius + offset) + ' ' + (coords.leftSmallArcRadius + offset) + ' 0 0 1 ' +
                (coords.leftFullExtent + offset) + ' ' + (coords.verticalFullExtent - offset) +
                ' L ' +
                (coords.rightFullExtent - offset - arrowLen) + ' ' + (coords.verticalFullExtent - offset) +
                ' A ' +
                (coords.leftLargeArcRadius + offset) + ' ' + (coords.leftSmallArcRadius + offset) + ' 0 0 1 ' +
                (coords.rightFullExtent + offset - arrowLen) + ' ' + coords.verticalRightInnerExtent;
        } else {
            pathString += ' A ' +
                (coords.leftLargeArcRadius - offset) + ' ' + (coords.leftLargeArcRadius - offset) + ' 0 0 0 ' +
                coords.leftInnerExtent + ' ' + (coords.verticalFullExtent + offset) +
                ' L ' +
                (coords.rightInnerExtent - arrowLen) + ' ' + (coords.verticalFullExtent + offset) +
                ' A ' +
                (coords.rightLargeArcRadius - offset) + ' ' + (coords.rightLargeArcRadius - offset) + ' 0 0 0 ' +
                (coords.rightFullExtent + offset - arrowLen) + ' ' + coords.verticalRightInnerExtent;
        }

        pathString += ' L ' +
            (coords.rightFullExtent + offset - arrowLen) + ' ' + (coords.targetY - coords.rightSmallArcRadius) +
            ' A ' +
            (coords.rightLargeArcRadius - offset) + ' ' + (coords.rightSmallArcRadius - offset) + ' 0 0 0 ' +
            (coords.rightInnerExtent - arrowLen) + ' ' + (coords.targetY - offset) +
            ' L ' +
            (coords.targetX - arrowLen) + ' ' + (coords.targetY - offset) +
            (arrowLen > 0 ? ' L ' + coords.targetX + ' ' + coords.targetY : '') +
            'Z';
    } else {
        pathString =
            'M ' + (coords.targetX - arrowLen) + ' ' + (coords.targetY - offset) + ' ' +
            ' L ' + (coords.rightInnerExtent - arrowLen) + ' ' + (coords.targetY - offset) +
            ' A ' + (coords.rightLargeArcRadius + offset) + ' ' + (coords.rightSmallArcRadius + offset) + ' 0 0 0 ' + (coords.rightFullExtent - offset - arrowLen) + ' ' + (coords.targetY + coords.rightSmallArcRadius) +
            ' L ' + (coords.rightFullExtent - offset - arrowLen) + ' ' + coords.verticalRightInnerExtent;

        if (isSourceBeforeTarget && isPathOverlapped) {
            pathString += ' A ' + (coords.rightLargeArcRadius + offset) + ' ' + (coords.rightLargeArcRadius + offset) + ' 0 0 0 ' +
                (coords.rightInnerExtent - offset - arrowLen) + ' ' + (coords.verticalFullExtent + offset) +
                ' L ' + (coords.rightFullExtent + offset - arrowLen - (coords.rightLargeArcRadius - offset)) + ' ' + (coords.verticalFullExtent + offset) +
                ' A ' + (coords.rightLargeArcRadius + offset) + ' ' + (coords.rightLargeArcRadius + offset) + ' 0 0 0 ' +
                (coords.leftFullExtent + offset) + ' ' + coords.verticalLeftInnerExtent;  
        } else if (isSourceBeforeTarget) {
            pathString += ' A ' + (coords.rightLargeArcRadius - offset) + ' ' + (coords.rightSmallArcRadius - offset) + ' 0 0 1 ' +
                (coords.rightFullExtent - arrowLen - offset - (coords.rightLargeArcRadius - offset)) + ' ' + (coords.verticalFullExtent - offset) +
                ' L ' + (coords.leftFullExtent + offset + (coords.rightLargeArcRadius - offset)) + ' ' + (coords.verticalFullExtent - offset) +
                ' A ' + (coords.rightLargeArcRadius - offset) + ' ' + (coords.rightSmallArcRadius - offset) + ' 0 0 1 ' +
                (coords.leftFullExtent + offset) + ' ' + coords.verticalLeftInnerExtent;
        } else {
            pathString += ' A ' + (coords.rightLargeArcRadius + offset) + ' ' + (coords.rightLargeArcRadius + offset) + ' 0 0 0 ' + (coords.rightInnerExtent - arrowLen) + ' ' + (coords.verticalFullExtent + offset) +
                ' L ' + coords.leftInnerExtent + ' ' + (coords.verticalFullExtent + offset) +
                ' A ' + (coords.leftLargeArcRadius + offset) + ' ' + (coords.leftLargeArcRadius + offset) + ' 0 0 0 ' + (coords.leftFullExtent + offset) + ' ' + coords.verticalLeftInnerExtent;
        }

        pathString += ' L ' + (coords.leftFullExtent + offset) + ' ' + (coords.sourceY + coords.leftSmallArcRadius) +
            ' A ' + (coords.leftLargeArcRadius + offset) + ' ' + (coords.leftSmallArcRadius + offset) + ' 0 0 0 ' + coords.leftInnerExtent + ' ' + (coords.sourceY - offset) +
            ' L ' + coords.sourceX + ' ' + (coords.sourceY - offset) +

            // Walking back
            ' L ' + coords.sourceX + ' ' + (coords.sourceY + offset) +
            ' L ' + coords.leftInnerExtent + ' ' + (coords.sourceY + offset) +
            ' A ' + (coords.leftLargeArcRadius - offset) + ' ' + (coords.leftSmallArcRadius - offset) + ' 0 0 1 ' + (coords.leftFullExtent - offset) + ' ' + (coords.sourceY + coords.leftSmallArcRadius) +
            ' L ' + (coords.leftFullExtent - offset) + ' ' + coords.verticalLeftInnerExtent;

        if (isSourceBeforeTarget && isPathOverlapped) {
            pathString +=
                ' A ' + (coords.rightLargeArcRadius - offset) + ' ' + (coords.rightSmallArcRadius - offset) + ' 0 0 1 ' +
                (coords.leftFullExtent - offset - (coords.rightLargeArcRadius - offset)) + ' ' + (coords.verticalFullExtent - offset) +
                ' L ' + (coords.rightFullExtent + offset - arrowLen + (coords.rightLargeArcRadius - offset)) + ' ' + (coords.verticalFullExtent - offset) +
                ' A ' + (coords.rightLargeArcRadius - offset) + ' ' + (coords.rightSmallArcRadius - offset) + ' 0 0 1 ' +
                (coords.rightFullExtent + offset - arrowLen) + ' ' + coords.verticalRightInnerExtent; 
        } else if (isSourceBeforeTarget) {
            pathString += ' A ' + (coords.rightLargeArcRadius + offset) + ' ' + (coords.rightLargeArcRadius + offset) + ' 0 0 0 ' + (coords.leftFullExtent + offset) + ' ' + (coords.verticalFullExtent + offset) +
                ' L ' + (coords.rightFullExtent - arrowLen - offset) + ' ' + (coords.verticalFullExtent + offset) +
                ' A ' + (coords.rightLargeArcRadius + offset) + ' ' + (coords.rightLargeArcRadius + offset) + ' 0 0 0 ' + (coords.rightFullExtent + offset - arrowLen) + ' ' + coords.verticalRightInnerExtent;
        } else {
            pathString += ' A ' + (coords.leftLargeArcRadius - offset) + ' ' + (coords.leftLargeArcRadius - offset) + ' 0 0 1 ' + coords.leftInnerExtent + ' ' + (coords.verticalFullExtent - offset) +
                ' L ' + (coords.rightInnerExtent - arrowLen) + ' ' + (coords.verticalFullExtent - offset) +
                ' A ' + (coords.rightLargeArcRadius - offset) + ' ' + (coords.rightLargeArcRadius - offset) + ' 0 0 1 ' + (coords.rightFullExtent + offset - arrowLen) + ' ' + coords.verticalRightInnerExtent;
        }

        pathString += ' L ' + (coords.rightFullExtent + offset - arrowLen) + ' ' + (coords.targetY + coords.rightSmallArcRadius) +
            ' A ' + (coords.rightLargeArcRadius - offset) + ' ' + (coords.rightSmallArcRadius - offset) + ' 0 0 1 ' + (coords.rightInnerExtent - arrowLen) + ' ' + (coords.targetY + offset) +
            ' L ' + (coords.targetX - arrowLen) + ' ' + (coords.targetY + offset) + (arrowLen > 0 ? ' L ' + coords.targetX + ' ' + coords.targetY : '') + 'Z';
    }
    return pathString;
}

function linkPath() {
    var curvature = 0.5;
    function path(d) {
        var arrowLen = d.linkArrowLength;
        if(d.link.circular) {
            return createCircularClosedPathString(d.link, arrowLen);
        } else {
            var maxArrowLength = Math.abs((d.link.target.x0 - d.link.source.x1) / 2);
            if(arrowLen > maxArrowLength) {
                arrowLen = maxArrowLength;
            }
            var x0 = d.link.source.x1;
            var x1 = d.link.target.x0 - arrowLen;
            var xi = interpolateNumber(x0, x1);
            var x2 = xi(curvature);
            var x3 = xi(1 - curvature);
            var y0a = d.link.y0 - d.link.width / 2;
            var y0b = d.link.y0 + d.link.width / 2;
            var y1a = d.link.y1 - d.link.width / 2;
            var y1b = d.link.y1 + d.link.width / 2;
            var start = 'M' + x0 + ',' + y0a;
            var upperCurve = 'C' + x2 + ',' + y0a +
                ' ' + x3 + ',' + y1a +
                ' ' + x1 + ',' + y1a;
            var lowerCurve = 'C' + x3 + ',' + y1b +
                ' ' + x2 + ',' + y0b +
                ' ' + x0 + ',' + y0b;

            var rightEnd = arrowLen > 0 ? 'L' + (x1 + arrowLen) + ',' + (y1a + d.link.width / 2) : '';
            rightEnd += 'L' + x1 + ',' + y1b;
            return start + upperCurve + rightEnd + lowerCurve + 'Z';
        }
    }
    return path;
}

// Builds the permanent-label string for a link from textinfo / texttemplate.
// Returns null when the feature is opted out, so that traces which do not use it
// do no per-link work at all.
function linkTextGetter(gd, trace) {
    const linkAttr = trace.link;
    const textinfo = linkAttr.textinfo;
    const texttemplate = linkAttr.texttemplate;
    const flags = (textinfo && textinfo !== 'none') ? textinfo.split('+') : [];
    const hasTemplate = Array.isArray(texttemplate) ? texttemplate.length > 0 : !!texttemplate;
    if(!flags.length && !hasTemplate) return null;

    // the formatter depends on the trace only, so build it once per draw
    const formatValue = Lib.numberFormat(trace.valueformat);
    const vSuf = trace.valuesuffix;
    const locale = gd._fullLayout._d3locale;

    return (l, i) => {
        const valueLabel = `${formatValue(l.value)}${vSuf}`;

        const tt = Array.isArray(texttemplate) ? texttemplate[i] : texttemplate;
        if(tt) {
            return Lib.texttemplateString({
                template: tt,
                labels: {valueLabel: valueLabel},
                data: [{
                    label: l.label,
                    value: l.value,
                    valueLabel: valueLabel,
                    source: l.source,
                    target: l.target,
                    customdata: l.customdata
                }, trace._meta],
                locale: locale,
                fallback: linkAttr.texttemplatefallback
            });
        }

        if(!flags.length) return '';
        const parts = [];
        if(flags.indexOf('label') !== -1 && l.label) parts.push(l.label);
        if(flags.indexOf('value') !== -1) parts.push(valueLabel);
        return parts.join('<br>');
    };
}

// Counter-transform that cancels the group matrix applied in sankeyTransform, so
// the label glyphs always read left-to-right and upright. For every combination
// the product (group matrix x this) is the identity:
//   h + forward : matrix( 1  0 0 1) -> ''
//   h + reversed: matrix(-1  0 0 1) -> scale(-1,1)
//   v + forward : matrix( 0  1 1 0) -> scale(-1,1) rotate(90)
//   v + reversed: matrix( 0 -1 1 0) -> rotate(90)
// Shared by the node labels and the permanent link labels.
function uprightTransform(d) {
    if(d.horizontal) return d.reversed ? 'scale(-1,1)' : '';
    return d.reversed ? strRotate(90) : `scale(-1,1)${strRotate(90)}`;
}

// Positions a permanent link label at the link midpoint (layout frame) and keeps
// the glyphs upright. The midpoint stays in the layout frame: the enclosing
// `.sankey` group already carries the orientation/direction transform, so the
// coordinates themselves must not be mirrored here. The trailing translate runs
// in the already uprighted frame and is therefore a plain screen-space shift: it
// centres the whole text block on the anchor instead of its first baseline,
// using the same block metric as the node labels.
function linkLabelTransform(d) {
    const l = d.link;
    let midX, midY;
    if(l.circular) {
        // same anchor as the hover label (see hoverCenterPosition in plot.js)
        midX = (l.circularPathData.leftInnerExtent + l.circularPathData.rightInnerExtent) / 2;
        midY = l.circularPathData.verticalFullExtent;
    } else {
        // Anchor at the middle of the arrow body: when arrows are shown, the
        // head occupies the end of the link at the target side, so it is
        // excluded from the span. The clamping matches linkPath() exactly
        // (arrow head capped at half the straight span), so the anchor always
        // agrees with the drawn path, including on drag frames where the
        // layout moves after the link models were built.
        const maxArrowLength = Math.abs((l.target.x0 - l.source.x1) / 2);
        const arrowLen = Math.min(d.linkArrowLength, maxArrowLength);
        midX = (l.source.x1 + l.target.x0 - arrowLen) / 2;
        midY = (l.y0 + l.y1) / 2;
    }
    const blockShift = l.trace.link.textfont.size *
        (CAP_SHIFT - ((d.linkLabelLines || 1) - 1) * LINE_SPACING) / 2;

    return `${strTranslate(midX, midY)}${uprightTransform(d.parent)}${strTranslate(0, blockShift)}`;
}

function nodeModel(d, n) {
    var zoneThicknessPad = c.nodePadAcross;
    var zoneLengthPad = d.nodePad / 2;
    n.dx = n.x1 - n.x0;
    n.dy = n.y1 - n.y0;
    var visibleThickness = n.dx;
    var visibleLength = Math.max(0.5, n.dy);

    var key = 'node_' + n.pointNumber;
    // If it's a group, it's mutable and should be unique
    if(n.group) {
        key = Lib.randstr();
    }

    // for event data
    n.trace = d.trace;
    n.curveNumber = d.trace.index;

    return {
        index: n.pointNumber,
        key: key,
        partOfGroup: n.partOfGroup || false,
        group: n.group,
        traceId: d.key,
        trace: d.trace,
        node: n,
        nodePad: d.nodePad,
        nodeLineColor: d.nodeLineColor,
        nodeLineWidth: d.nodeLineWidth,
        textFont: d.textFont,
        size: d.horizontal ? d.height : d.width,
        visibleWidth: Math.ceil(visibleThickness),
        visibleHeight: visibleLength,
        zoneX: -zoneThicknessPad,
        zoneY: -zoneLengthPad,
        zoneWidth: visibleThickness + 2 * zoneThicknessPad,
        zoneHeight: visibleLength + 2 * zoneLengthPad,
        labelY: d.horizontal ? n.dy / 2 + 1 : n.dx / 2 + 1,
        left: n.originalLayer === 1,
        sizeAcross: d.width,
        forceLayouts: d.forceLayouts,
        horizontal: d.horizontal,
        reversed: d.reversed,
        rgb: Color.rgb(n.color),
        alpha: Color.parse(n.color).alpha,
        valueFormat: d.valueFormat,
        valueSuffix: d.valueSuffix,
        sankey: d.sankey,
        graph: d.graph,
        arrangement: d.arrangement,
        uniqueNodeLabelPathId: [d.guid, d.key, key].join('_'),
        interactionState: d.interactionState,
        figure: d
    };
}

// rendering snippets

function updateNodePositions(sankeyNode) {
    sankeyNode
        .attr('transform', function(d) {
            return strTranslate(d.node.x0.toFixed(3), (d.node.y0).toFixed(3));
        });
}

function updateNodeShapes(sankeyNode) {
    sankeyNode.call(updateNodePositions);
}

function updateShapes(sankeyNode, sankeyLink, sankeyLinkLabel) {
    sankeyNode.call(updateNodeShapes);
    sankeyLink.attr('d', linkPath());
    // empty selection when the permanent labels are not opted in
    sankeyLinkLabel.attr('transform', linkLabelTransform);
}

function sizeNode(rect) {
    rect
      .attr('width', function(d) {return d.node.x1 - d.node.x0;})
      .attr('height', function(d) {return d.visibleHeight;});
}

function salientEnough(d) {return (d.link.width > 1 || d.linkLineWidth > 0);}

function sankeyTransform(d) {
    if(d.horizontal) {
        if(d.reversed) {
            // horizontal + reversed: sources on the right, flow leftward; a mirror of forward.
            return strTranslate(d.translateX + d.width, d.translateY) + 'matrix(-1 0 0 1 0 0)';
        }
        // horizontal + forward: sources on the left, flow rightward.
        return strTranslate(d.translateX, d.translateY) + 'matrix(1 0 0 1 0 0)';
    }
    if(d.reversed) {
        // vertical + reversed: sources at the bottom, flow upward; a mirror of forward.
        // Pure 90deg rotation (det +1) keeps the cross axis intact.
        return strTranslate(d.translateX, d.translateY + d.height) + 'matrix(0 -1 1 0 0 0)';
    }
    // vertical + forward: reflection about y=x, sources at the top, flow downward.
    return strTranslate(d.translateX, d.translateY) + 'matrix(0 1 1 0 0 0)';
}

// event handling

function attachPointerEvents(selection, sankey, eventSet) {
    selection
        .on('.basic', null) // remove any preexisting handlers
        .on('mouseover.basic', function(d) {
            if(!d.interactionState.dragInProgress && !d.partOfGroup) {
                eventSet.hover(this, d, sankey);
                d.interactionState.hovered = [this, d];
            }
        })
        .on('mousemove.basic', function(d) {
            if(!d.interactionState.dragInProgress && !d.partOfGroup) {
                eventSet.follow(this, d);
                d.interactionState.hovered = [this, d];
            }
        })
        .on('mouseout.basic', function(d) {
            if(!d.interactionState.dragInProgress && !d.partOfGroup) {
                eventSet.unhover(this, d, sankey);
                d.interactionState.hovered = false;
            }
        })
        .on('click.basic', function(d) {
            if(d.interactionState.hovered) {
                eventSet.unhover(this, d, sankey);
                d.interactionState.hovered = false;
            }
            if(!d.interactionState.dragInProgress && !d.partOfGroup) {
                eventSet.select(this, d, sankey);
            }
        });
}

function attachDragHandler(sankeyNode, sankeyLink, sankeyLinkLabel, callbacks, gd) {
    var dragBehavior = d3.behavior.drag()
        .origin(function(d) {
            return {
                x: d.node.x0 + d.visibleWidth / 2,
                y: d.node.y0 + d.visibleHeight / 2
            };
        })

        .on('dragstart', function(d) {
            if(d.arrangement === 'fixed') return;
            Lib.ensureSingle(gd._fullLayout._infolayer, 'g', 'dragcover', function(s) {
                gd._fullLayout._dragCover = s;
            });
            Lib.raiseToTop(this);
            d.interactionState.dragInProgress = d.node;

            saveCurrentDragPosition(d.node);
            if(d.interactionState.hovered) {
                callbacks.nodeEvents.unhover.apply(0, d.interactionState.hovered);
                d.interactionState.hovered = false;
            }
            if(d.arrangement === 'snap') {
                var forceKey = d.traceId + '|' + d.key;
                if(d.forceLayouts[forceKey]) {
                    d.forceLayouts[forceKey].alpha(1);
                } else { // make a forceLayout if needed
                    attachForce(sankeyNode, forceKey, d, gd);
                }
                startForce(sankeyNode, sankeyLink, sankeyLinkLabel, d, forceKey, gd);
            }
        })

        .on('drag', function(d) {
            if(d.arrangement === 'fixed') return;
            var x = d3.event.x;
            var y = d3.event.y;
            if(d.arrangement === 'snap') {
                d.node.x0 = x - d.visibleWidth / 2;
                d.node.x1 = x + d.visibleWidth / 2;
                d.node.y0 = y - d.visibleHeight / 2;
                d.node.y1 = y + d.visibleHeight / 2;
            } else {
                if(d.arrangement === 'freeform') {
                    d.node.x0 = x - d.visibleWidth / 2;
                    d.node.x1 = x + d.visibleWidth / 2;
                }
                y = Math.max(0, Math.min(d.size - d.visibleHeight / 2, y));
                d.node.y0 = y - d.visibleHeight / 2;
                d.node.y1 = y + d.visibleHeight / 2;
            }

            saveCurrentDragPosition(d.node);
            if(d.arrangement !== 'snap') {
                d.sankey.update(d.graph);
                updateShapes(sankeyNode.filter(sameLayer(d)), sankeyLink, sankeyLinkLabel);
            }
        })

        .on('dragend', function(d) {
            if(d.arrangement === 'fixed') return;
            d.interactionState.dragInProgress = false;
            for(var i = 0; i < d.node.childrenNodes.length; i++) {
                d.node.childrenNodes[i].x = d.node.x;
                d.node.childrenNodes[i].y = d.node.y;
            }
            if(d.arrangement !== 'snap') persistFinalNodePositions(d, gd);
        });

    sankeyNode
        .on('.drag', null) // remove possible previous handlers
        .call(dragBehavior);
}

function attachForce(sankeyNode, forceKey, d, gd) {
    // Attach force to nodes in the same column (same x coordinate)
    switchToForceFormat(d.graph.nodes);
    var nodes = d.graph.nodes
        .filter(function(n) {return n.originalX === d.node.originalX;})
        // Filter out children
        .filter(function(n) {return !n.partOfGroup;});
    d.forceLayouts[forceKey] = d3Force.forceSimulation(nodes)
        .alphaDecay(0)
        .force('collide', d3Force.forceCollide()
            .radius(function(n) {return n.dy / 2 + d.nodePad / 2;})
            .strength(1)
            .iterations(c.forceIterations))
        .force('constrain', snappingForce(sankeyNode, forceKey, nodes, d, gd))
        .stop();
}

function startForce(sankeyNode, sankeyLink, sankeyLinkLabel, d, forceKey, gd) {
    window.requestAnimationFrame(function faster() {
        var i;
        for(i = 0; i < c.forceTicksPerFrame; i++) {
            d.forceLayouts[forceKey].tick();
        }

        var nodes = d.graph.nodes;
        switchToSankeyFormat(nodes);

        d.sankey.update(d.graph);
        updateShapes(sankeyNode.filter(sameLayer(d)), sankeyLink, sankeyLinkLabel);

        if(d.forceLayouts[forceKey].alpha() > 0) {
            window.requestAnimationFrame(faster);
        } else {
            // Make sure the final x position is equal to its original value
            // because the force simulation will have numerical error
            var x = d.node.originalX;
            d.node.x0 = x - d.visibleWidth / 2;
            d.node.x1 = x + d.visibleWidth / 2;

            persistFinalNodePositions(d, gd);
        }
    });
}

function snappingForce(sankeyNode, forceKey, nodes, d) {
    return function _snappingForce() {
        var maxVelocity = 0;
        for(var i = 0; i < nodes.length; i++) {
            var n = nodes[i];
            if(n === d.interactionState.dragInProgress) { // constrain node position to the dragging pointer
                n.x = n.lastDraggedX;
                n.y = n.lastDraggedY;
            } else {
                n.vx = (n.originalX - n.x) / c.forceTicksPerFrame; // snap to layer
                n.y = Math.min(d.size - n.dy / 2, Math.max(n.dy / 2, n.y)); // constrain to extent
            }
            maxVelocity = Math.max(maxVelocity, Math.abs(n.vx), Math.abs(n.vy));
        }
        if(!d.interactionState.dragInProgress && maxVelocity < 0.1 && d.forceLayouts[forceKey].alpha() > 0) {
            d.forceLayouts[forceKey].alpha(0); // This will stop the animation loop
        }
    };
}

// basic data utilities

function persistFinalNodePositions(d, gd) {
    // Write by pointNumber because graph.nodes omits unlinked nodes
    const x = [...d.trace.node.x];
    const y = [...d.trace.node.y];
    for (const node of d.graph.nodes) {
        if (node.partOfGroup) continue;
        const nodeX = (node.x0 + node.x1) / 2;
        const nodeY = (node.y0 + node.y1) / 2;
        if (d.horizontal) {
            x[node.pointNumber] = nodeX / d.figure.width;
            y[node.pointNumber] = nodeY / d.figure.height;
        } else {
            x[node.pointNumber] = nodeX / d.figure.height;
            y[node.pointNumber] = nodeY / d.figure.width;
        }
    }
    Registry.call('_guiRestyle', gd, {
        'node.x': [x],
        'node.y': [y]
    }, d.trace.index)
    .then(function() {
        if(gd._fullLayout._dragCover) gd._fullLayout._dragCover.remove();
    });
}

function persistOriginalPlace(nodes) {
    var distinctLayerPositions = [];
    var i;
    for(i = 0; i < nodes.length; i++) {
        nodes[i].originalX = (nodes[i].x0 + nodes[i].x1) / 2;
        nodes[i].originalY = (nodes[i].y0 + nodes[i].y1) / 2;
        if(distinctLayerPositions.indexOf(nodes[i].originalX) === -1) {
            distinctLayerPositions.push(nodes[i].originalX);
        }
    }
    distinctLayerPositions.sort(function(a, b) {return a - b;});
    for(i = 0; i < nodes.length; i++) {
        nodes[i].originalLayerIndex = distinctLayerPositions.indexOf(nodes[i].originalX);
        nodes[i].originalLayer = nodes[i].originalLayerIndex / (distinctLayerPositions.length - 1);
    }
}

function saveCurrentDragPosition(d) {
    d.lastDraggedX = d.x0 + d.dx / 2;
    d.lastDraggedY = d.y0 + d.dy / 2;
}

function sameLayer(d) {
    return function(n) {return n.node.originalX === d.node.originalX;};
}

function switchToForceFormat(nodes) {
    // force uses x, y as centers
    for(var i = 0; i < nodes.length; i++) {
        nodes[i].y = (nodes[i].y0 + nodes[i].y1) / 2;
        nodes[i].x = (nodes[i].x0 + nodes[i].x1) / 2;
    }
}

function switchToSankeyFormat(nodes) {
    // sankey uses x0, x1, y0, y1
    for(var i = 0; i < nodes.length; i++) {
        nodes[i].y0 = nodes[i].y - nodes[i].dy / 2;
        nodes[i].y1 = nodes[i].y0 + nodes[i].dy;

        nodes[i].x0 = nodes[i].x - nodes[i].dx / 2;
        nodes[i].x1 = nodes[i].x0 + nodes[i].dx;
    }
}

// scene graph
module.exports = function(gd, svg, calcData, layout, callbacks) {
    var isStatic = gd._context.staticPlot;

    // To prevent animation on first render
    var firstRender = false;
    Lib.ensureSingle(gd._fullLayout._infolayer, 'g', 'first-render', function() {
        firstRender = true;
    });

    // To prevent animation on dragging
    var dragcover = gd._fullLayout._dragCover;

    var styledData = calcData
            .filter(function(d) {return unwrap(d).trace.visible;})
            .map(sankeyModel.bind(null, layout));

    var sankey = svg.selectAll('.' + c.cn.sankey)
        .data(styledData, keyFun);

    sankey.exit()
        .remove();

    sankey.enter()
        .append('g')
        .classed(c.cn.sankey, true)
        .style('box-sizing', 'content-box')
        .style('position', 'absolute')
        .style('left', 0)
        .style('shape-rendering', 'geometricPrecision')
        .style('pointer-events', isStatic ? 'none' : 'auto')
        .attr('transform', sankeyTransform);

    sankey.each(function(d, i) {
        gd._fullData[i]._sankey = d;
        // Create dragbox if missing
        var dragboxClassName = 'bgsankey-' + d.trace.uid + '-' + i;
        Lib.ensureSingle(gd._fullLayout._draggers, 'rect', dragboxClassName);

        gd._fullData[i]._bgRect = d3.select('.' + dragboxClassName);

        // Style dragbox
        gd._fullData[i]._bgRect
          .style('pointer-events', isStatic ? 'none' : 'all')
          .attr('width', d.width)
          .attr('height', d.height)
          .attr('x', d.translateX)
          .attr('y', d.translateY)
          .classed('bgsankey', true)
          .style({fill: 'transparent', 'stroke-width': 0});
    });

    sankey.transition()
        .ease(c.ease).duration(c.duration)
        .attr('transform', sankeyTransform);

    var sankeyLinks = sankey.selectAll('.' + c.cn.sankeyLinks)
        .data(repeat, keyFun);

    sankeyLinks.enter()
        .append('g')
        .classed(c.cn.sankeyLinks, true)
        .style('fill', 'none');

    var sankeyLink = sankeyLinks.selectAll('.' + c.cn.sankeyLink)
          .data(linkModels, keyFun);

    sankeyLink
          .enter().append('path')
          .classed(c.cn.sankeyLink, true)
          .call(attachPointerEvents, sankey, callbacks.linkEvents);

    sankeyLink
        .style('stroke', d => salientEnough(d) ? Color.rgb(d.linkLineColor) : d.rgb)
        .style('stroke-opacity', d => salientEnough(d) ? Color.opacity(d.linkLineColor) : d.alpha)
        .style('fill', d => d.rgb)
        .style('fill-opacity', d => d.alpha)
        .style('stroke-width', d => salientEnough(d) ? d.linkLineWidth : 1)
        .attr('d', linkPath());

    sankeyLink
        .style('opacity', function() { return (gd._context.staticPlot || firstRender || dragcover) ? 1 : 0;})
        .transition()
        .ease(c.ease).duration(c.duration)
        .style('opacity', 1);

    sankeyLink.exit()
        .transition()
        .ease(c.ease).duration(c.duration)
        .style('opacity', 0)
        .remove();

    // Own group, appended between the links and the nodes: entering link paths
    // of a later draw must not end up on top of already rendered labels.
    const sankeyLinkLabelSet = sankey.selectAll(`.${c.cn.sankeyLinkLabelSet}`)
        .data(repeat, keyFun);

    sankeyLinkLabelSet.enter()
        .append('g')
        .classed(c.cn.sankeyLinkLabelSet, true)
        .style('pointer-events', 'none');

    const sankeyLinkLabel = sankeyLinkLabelSet.selectAll(`.${c.cn.sankeyLinkLabel}`)
        .data((d) => {
            const getText = linkTextGetter(gd, d.trace);
            if(!getText) return [];
            const out = [];
            linkModels(d).forEach((m) => {
                // pointNumber indexes the input arrays, so it is the one an
                // arrayOk texttemplate has to be looked up with
                const txt = getText(m.link, m.pointNumber);
                if(!txt) return;
                m.linkLabelText = txt;
                out.push(m);
            });
            return out;
        }, keyFun);

    sankeyLinkLabel.enter()
        .append('text')
        .classed(c.cn.sankeyLinkLabel, true)
        .attr('text-anchor', 'middle');

    sankeyLinkLabel
        .attr('data-notex', 1)
        .text((d) => d.linkLabelText)
        .each(function(d) {
            const e = d3.select(this);
            Drawing.font(e, d.link.trace.link.textfont);
            svgTextUtils.convertToTspans(e, gd);
            // cached for linkLabelTransform, which is re-applied on every drag
            // frame and must not query the DOM there
            d.linkLabelLines = svgTextUtils.lineCount(e);
        })
        .attr('transform', linkLabelTransform)
        .style('opacity', () => (gd._context.staticPlot || firstRender || dragcover) ? 1 : 0)
        .transition()
        .ease(c.ease).duration(c.duration)
        .style('opacity', 1);

    sankeyLinkLabel.exit()
        .transition()
        .ease(c.ease).duration(c.duration)
        .style('opacity', 0)
        .remove();

    var sankeyNodeSet = sankey.selectAll('.' + c.cn.sankeyNodeSet)
        .data(repeat, keyFun);

    sankeyNodeSet.enter()
        .append('g')
        .classed(c.cn.sankeyNodeSet, true);

    sankeyNodeSet
        .style('cursor', function(d) {
            switch(d.arrangement) {
                case 'fixed': return 'default';
                case 'perpendicular': return 'ns-resize';
                default: return 'move';
            }
        });

    var sankeyNode = sankeyNodeSet.selectAll('.' + c.cn.sankeyNode)
        .data(function(d) {
            var nodes = d.graph.nodes;
            persistOriginalPlace(nodes);
            return nodes
              .map(nodeModel.bind(null, d));
        }, keyFun);

    sankeyNode.enter()
        .append('g')
        .classed(c.cn.sankeyNode, true)
        .call(updateNodePositions)
        .style('opacity', function(n) { return ((gd._context.staticPlot || firstRender) && !n.partOfGroup) ? 1 : 0;});

    sankeyNode
        .call(attachPointerEvents, sankey, callbacks.nodeEvents)
        .call(attachDragHandler, sankeyLink, sankeyLinkLabel, callbacks, gd); // has to be here as it binds sankeyLink

    sankeyNode
        .transition()
        .ease(c.ease).duration(c.duration)
        .call(updateNodePositions)
        .style('opacity', function(n) { return n.partOfGroup ? 0 : 1;});

    sankeyNode.exit()
        .transition()
        .ease(c.ease).duration(c.duration)
        .style('opacity', 0)
        .remove();

    var nodeRect = sankeyNode.selectAll('.' + c.cn.nodeRect)
        .data(repeat);

    nodeRect.enter()
        .append('rect')
        .classed(c.cn.nodeRect, true)
        .call(sizeNode);

    nodeRect
        .style('stroke-width', function(d) {return d.nodeLineWidth;})
        .style('stroke', function(d) {return Color.rgb(d.nodeLineColor);})
        .style('stroke-opacity', function(d) {return Color.opacity(d.nodeLineColor);})
        .style('fill', d => d.rgb)
        .style('fill-opacity', d => d.alpha);

    nodeRect.transition()
        .ease(c.ease).duration(c.duration)
        .call(sizeNode);

    var nodeLabel = sankeyNode.selectAll('.' + c.cn.nodeLabel)
        .data(repeat);

    nodeLabel.enter()
        .append('text')
        .classed(c.cn.nodeLabel, true)
        .style('cursor', 'default');

    nodeLabel
        .attr('data-notex', 1) // prohibit tex interpretation until we can handle tex and regular text together
        .text(function(d) { return d.node.label; })
        .each(function(d) {
            var e = d3.select(this);
            Drawing.font(e, d.textFont);
            svgTextUtils.convertToTspans(e, gd);
        })
        .attr('text-anchor', function(d) {
            // horizontal: aligned to the outer edge (reversed flips which side is outer).
            // vertical: inside-node placement, anchored at 'start'.
            if(!d.horizontal) return 'start';
            return (d.left !== d.reversed) ? 'end' : 'start';
        })
        .attr('transform', function(d) {
            var e = d3.select(this);
            // how much to shift a multi-line label to center it vertically.
            var nLines = svgTextUtils.lineCount(e);
            var blockHeight = d.textFont.size * (
                (nLines - 1) * LINE_SPACING - CAP_SHIFT
            );

            var pad = d.nodeLineWidth / 2 + TEXTPAD;

            if(!d.horizontal) {
                // vertical: label sits inside the node, centered along its length. 
                // forward's local flip (scale(-1,1) + rotate(90)) is a reflection, 
                // reversed's (rotate(90) alone) a pure rotation; the group
                // matrix has the same opposing handedness. That flips the sign with which
                // the CAP_SHIFT baseline correction (baked into blockHeight) lands on
                // screen, so it must be applied with the opposite sign for reversed -
                // otherwise the label renders about half a line height too high.
                var posY = d.reversed
                    ? (d.visibleWidth + blockHeight) / 2
                    : (d.visibleWidth - blockHeight) / 2;
                return strTranslate(posY, pad) + uprightTransform(d);
            }

            // horizontal: center along the node length, place just past the thickness edge.
            var posX = pad;
            var posY = (d.visibleHeight - blockHeight) / 2;
            if(d.left) {
                posX = -posX;
            } else {
                posX += d.visibleWidth;
            }
            return strTranslate(posX, posY) + uprightTransform(d);
        });

    nodeLabel
        .transition()
        .ease(c.ease).duration(c.duration);
};
