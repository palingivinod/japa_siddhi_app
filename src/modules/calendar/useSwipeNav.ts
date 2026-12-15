import {useRef} from 'react';
import {PanResponder} from 'react-native';

/**
 * Horizontal swipe for the calendar screens. Product rule: swipe LEFT goes to
 * the NEXT page (month / day) and swipe RIGHT goes to the PREVIOUS one.
 * Flip this one flag to reverse both screens.
 */
const SWIPE_LEFT_GOES_NEXT = true;

const SWIPE_DISTANCE = 45;

/**
 * Returns pan handlers to spread on a container View. Callbacks may change on
 * every render; the latest ones are always used.
 */
export const useSwipeNav = (onNext: () => void, onPrev: () => void) => {
  const next = useRef(onNext);
  const prev = useRef(onPrev);
  next.current = onNext;
  prev.current = onPrev;

  return useRef(
    PanResponder.create({
      // Capture phase: take clearly horizontal drags before the lists or
      // cards inside see them. Vertical scrolling is left alone.
      onMoveShouldSetPanResponderCapture: (_event, g) =>
        Math.abs(g.dx) > 18 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_event, g) => {
        const far = Math.abs(g.dx) >= SWIPE_DISTANCE;
        const quick = Math.abs(g.dx) >= 15 && Math.abs(g.vx) > 0.35;
        if (!far && !quick) {
          return;
        }
        const swipedLeft = g.dx < 0;
        const goNext = SWIPE_LEFT_GOES_NEXT ? swipedLeft : !swipedLeft;
        if (goNext) {
          next.current();
        } else {
          prev.current();
        }
      },
    }),
  ).current.panHandlers;
};
