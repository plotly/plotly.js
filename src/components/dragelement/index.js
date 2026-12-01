'use strict';

var mouseOffset = require('mouse-event-offset');
var hasHover = require('has-hover');
var supportsPassive = require('has-passive-events');

var removeElement = require('../../lib').removeElement;
var constants = require('../../plots/cartesian/constants');

var dragElement = module.exports = {};

dragElement.align = require('./align');
dragElement.getCursor = require('./cursor');

var unhover = require('./unhover');
dragElement.unhover = unhover.wrapped;
dragElement.unhoverRaw = unhover.raw;

/**
 * Abstracts click & drag interactions
 *
 * During the interaction, a "coverSlip" element - a transparent
 * div covering the whole page - is created, which has two key effects:
 * - Lets you drag beyond the boundaries of the plot itself without
 *   dropping (but if you drag all the way out of the browser window the
 *   interaction will end)
 * - Freezes the cursor: whatever mouse cursor the drag element had when the
 *   interaction started gets copied to the coverSlip for use until mouseup
 *
 * If the user executes a drag bigger than MINDRAG, callbacks will fire as:
 *      prepFn, moveFn (1 or more times), doneFn
 * If the user does not drag enough, prepFn and clickFn will fire.
 *
 * Note: If you cancel contextmenu, clickFn will fire even with a right click
 * (unlike native events) so you'll get a `plotly_click` event. Cancel context eg:
 *    gd.addEventListener('contextmenu', function(e) { e.preventDefault(); });
 * TODO: we should probably turn this into a `config` parameter, so we can fix it
 * such that if you *don't* cancel contextmenu, we can prevent partial drags, which
 * put you in a weird state.
 *
 * If the user clicks multiple times quickly, clickFn will fire each time
 * but numClicks will increase to help you recognize doubleclicks.
 *
 * @param {object} options with keys:
 *      element (required) the DOM element to drag
 *      prepFn (optional) function(event, startX, startY)
 *          executed on mousedown
 *          startX and startY are the clientX and clientY pixel position
 *          of the mousedown event
 *      moveFn (optional) function(dx, dy)
 *          executed on move, ONLY after we've exceeded MINDRAG
 *          (we keep executing moveFn if you move back to where you started)
 *          dx and dy are the net pixel offset of the drag,
 *          dragged is true/false, has the mouse moved enough to
 *          constitute a drag
 *      doneFn (optional) function(e)
 *          executed on mouseup, ONLY if we exceeded MINDRAG (so you can be
 *          sure that moveFn has been called at least once)
 *          numClicks is how many clicks we've registered within
 *          a doubleclick time
 *          e is the original mouseup event
 *      clickFn (optional) function(numClicks, e)
 *          executed on mouseup if we have NOT exceeded MINDRAG (ie moveFn
 *          has not been called at all)
 *          numClicks is how many clicks we've registered within
 *          a doubleclick time
 *          e is the original mousedown event
 *      clampFn (optional, function(dx, dy) return [dx2, dy2])
 *          Provide custom clamping function for small displacements.
 *          By default, clamping is done using `minDrag` to x and y displacements
 *          independently.
 *      cancelFn (optional) function(dragged, removed)
 *          runs after the browser cancels the touch or its target leaves the plot.
 *          dragged is true if the input moved more than minDrag.
 *          removed is true if Plotly removed the drag target.
 */
dragElement.init = function init(options) {
    var gd = options.gd;
    var numClicks = 1;
    var doubleClickDelay = gd._context.doubleClickDelay;
    var element = options.element;

    var startX,
        startY,
        newMouseDownTime,
        cursor,
        dragCover,
        initialEvent,
        initialTarget,
        rightClick;

    if(!gd._mouseDownTime) gd._mouseDownTime = 0;

    element.style.pointerEvents = 'all';

    element.onmousedown = onStart;

    if(!supportsPassive) {
        element.ontouchstart = onStart;
    } else {
        if(element._ontouchstart) {
            element.removeEventListener('touchstart', element._ontouchstart);
        }
        element._ontouchstart = onStart;
        element.addEventListener('touchstart', onStart, {passive: false});
    }

    function _clampFn(dx, dy, minDrag) {
        if(Math.abs(dx) < minDrag) dx = 0;
        if(Math.abs(dy) < minDrag) dy = 0;
        return [dx, dy];
    }

    var clampFn = options.clampFn || _clampFn;

    let moveEvent;
    let endEvent;
    let touchId;
    let button;

    function onStart(e) {
        const active = gd._activeDragElement;
        if (active) {
            const removed = !gd.contains(active);
            if (!removed && !active._lostEnd(e)) return;
            active._cancelDrag(removed);
        }
        // make dragging and dragged into properties of gd
        // so that others can look at and modify them
        gd._dragged = false;
        gd._dragging = true;
        var offset = pointerOffset(e);
        startX = offset[0];
        startY = offset[1];
        initialTarget = e.target;
        initialEvent = e;
        rightClick = e.buttons === 2 || e.ctrlKey;

        // fix Fx.hover for touch events
        if(typeof e.clientX === 'undefined' && typeof e.clientY === 'undefined') {
            e.clientX = startX;
            e.clientY = startY;
        }

        newMouseDownTime = (new Date()).getTime();
        if(newMouseDownTime - gd._mouseDownTime < doubleClickDelay) {
            // in a click train
            numClicks += 1;
        } else {
            // new click train
            numClicks = 1;
            gd._mouseDownTime = newMouseDownTime;
        }

        if(options.prepFn) options.prepFn(e, startX, startY);

        if(hasHover && !rightClick) {
            dragCover = coverSlip();
            dragCover.style.cursor = window.getComputedStyle(element).cursor;
        } else if(!hasHover) {
            // document acts as a dragcover for mobile, bc we can't create dragcover dynamically
            dragCover = document;
            cursor = window.getComputedStyle(document.documentElement).cursor;
            document.documentElement.style.cursor = window.getComputedStyle(element).cursor;
        }

        gd._activeDragElement = element;
        element._cancelDrag = (removed = true) => cancelDrag(removed);
        element._lostEnd = lostEnd;

        const touch = e.changedTouches && e.changedTouches[0];
        touchId = touch && touch.identifier;
        button = e.button;
        moveEvent = touch ? 'touchmove' : 'mousemove';
        endEvent = touch ? 'touchend' : 'mouseup';
        if (touch) document.addEventListener('touchcancel', onCancel);
        document.addEventListener(endEvent, onDone);

        if(options.dragmode !== false) {
            e.preventDefault();
            document.addEventListener(moveEvent, onMove, {passive: false});
        }

        return;
    }

    // A new press of the same mouse button, a touch list without the owning contact,
    // or a new contact with the identifier of the owner shows that the browser did not
    // deliver the end of this drag. A browser can reuse the identifier of an ended contact.
    function lostEnd(e) {
        if (touchId == null) return !e.changedTouches && e.button === button;
        if (!e.touches) return false;
        const hasOwner = contacts => Array.from(contacts).some(contact => contact.identifier === touchId);
        return hasOwner(e.changedTouches) || !hasOwner(e.touches);
    }

    function getContact(e) {
        if (touchId == null) return e;
        const contacts = e.changedTouches;
        for (let i = 0; i < contacts.length; i++) {
            if (contacts[i].identifier === touchId) return contacts[i];
        }
    }

    function onMove(e) {
        const contact = getContact(e);
        if (!contact) return;
        e.preventDefault();

        const offset = pointerOffset(contact);
        var minDrag = options.minDrag || constants.MINDRAG;
        var dxdy = clampFn(offset[0] - startX, offset[1] - startY, minDrag);
        var dx = dxdy[0];
        var dy = dxdy[1];

        if(dx || dy) {
            gd._dragged = true;
            dragElement.unhover(gd, e);
        }

        if(gd._dragged && options.moveFn && !rightClick) {
            gd._dragdata = {
                element: element,
                dx: dx,
                dy: dy
            };
            options.moveFn(dx, dy);
        }

        return;
    }

    function onCancel(e) {
        if (getContact(e)) cancelDrag(false);
    }

    function cancelDrag(removed) {
        const dragged = gd._dragged;
        endDrag();
        gd._dragging = false;
        gd._dragged = false;
        gd._mouseDownTime = 0;
        if (options.cancelFn) options.cancelFn(dragged, removed);
    }

    function endDrag() {
        delete element._cancelDrag;
        delete element._lostEnd;
        delete gd._activeDragElement;
        delete gd._dragdata;

        document.removeEventListener(moveEvent, onMove);
        document.removeEventListener(endEvent, onDone);
        document.removeEventListener('touchcancel', onCancel);

        if(hasHover) {
            removeElement(dragCover);
        } else if(cursor != null) {
            dragCover.documentElement.style.cursor = cursor;
            cursor = null;
        }
    }

    function onDone(e) {
        if (!getContact(e)) return;
        endDrag();
        if (options.dragmode !== false) e.preventDefault();

        if(!gd._dragging) {
            gd._dragged = false;
            return;
        }
        gd._dragging = false;

        // don't count as a dblClick unless the mouseUp is also within
        // the dblclick delay
        if((new Date()).getTime() - gd._mouseDownTime > doubleClickDelay) {
            numClicks = Math.max(numClicks - 1, 1);
        }

        if(gd._dragged) {
            if(options.doneFn) options.doneFn();
        } else {
            // If you're in a shadow DOM the target here gets pushed
            // up to the container in the main DOM. (why only here? IDK)
            // Don't make an event at all, just an object that looks like one,
            // since the shadow DOM puts restrictions on what can go in the event,
            // but copy as much as possible since it will be passed on to
            // plotly_click handlers
            var clickEvent;
            if (initialEvent.target === initialTarget) {
                clickEvent = initialEvent;
            } else {
                clickEvent = {
                    target: initialTarget,
                    srcElement: initialTarget,
                    toElement: initialTarget
                };
                Object.keys(initialEvent)
                    .concat(Object.keys(initialEvent.__proto__))
                    .forEach(k => {
                        var v = initialEvent[k];
                        if (!clickEvent[k] && (typeof v !== 'function')) {
                            clickEvent[k] = v;
                        }
                    });
            }
            if(options.clickFn) options.clickFn(numClicks, clickEvent);

            // If we haven't dragged, this should be a click. But because of the
            // coverSlip changing the element, the natural system might not generate one,
            // so we need to make our own. But right clicks don't normally generate
            // click events, only contextmenu events, which happen on mousedown.
            if(!rightClick) {
                initialTarget.dispatchEvent(new MouseEvent('click', e));
            }
        }

        gd._dragging = false;
        gd._dragged = false;
        return;
    }
};

function coverSlip() {
    var cover = document.createElement('div');

    cover.className = 'dragcover';
    var cStyle = cover.style;
    cStyle.position = 'fixed';
    cStyle.left = 0;
    cStyle.right = 0;
    cStyle.top = 0;
    cStyle.bottom = 0;
    cStyle.zIndex = 999999999;
    cStyle.background = 'none';

    document.body.appendChild(cover);

    return cover;
}

dragElement.coverSlip = coverSlip;

function pointerOffset(e) {
    return mouseOffset(
        e.changedTouches ? e.changedTouches[0] : e,
        document.body
    );
}
