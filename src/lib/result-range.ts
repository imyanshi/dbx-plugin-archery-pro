import { onBeforeUnmount, shallowRef } from "vue";
import type { CellRange } from "./result";

export function resultCell(event: Event): HTMLTableCellElement | null {
  return event.target instanceof Element ? event.target.closest("td.result-cell") : null;
}

/** 选区以当前页的显示坐标表示；首列行号不计入数据列。 */
function position(cell: HTMLTableCellElement) {
  const row = cell.parentElement as HTMLTableRowElement;
  return { row: row.sectionRowIndex, col: cell.cellIndex - 1 };
}

export function useResultRange() {
  const selection = shallowRef<CellRange | null>(null);
  let stopDrag: (() => void) | undefined;

  function clearSelection(): void {
    stopDrag?.();
    selection.value = null;
  }

  function startSelection(event: PointerEvent): void {
    const anchor = resultCell(event);
    if (!anchor || event.button !== 0 || event.pointerType !== "mouse") return;
    clearSelection();
    const body = event.currentTarget as HTMLTableSectionElement;
    const grid = body.closest<HTMLElement>(".grid-wrap")!;
    const head = (body.parentElement as HTMLTableElement).tHead!;
    const first = body.rows[0].cells[1];
    const start = position(anchor);
    let end = anchor;
    let frame = 0;
    let x = event.clientX;
    let y = event.clientY;

    // 捕获鼠标，即使拖出表格再松开也能正常结束；命中格用视口坐标判断。
    anchor.setPointerCapture(event.pointerId);
    anchor.focus({ preventScroll: true });

    function update(): void {
      const rect = grid.getBoundingClientRect();
      const top = rect.top + head.offsetHeight;
      const data = body.getBoundingClientRect();
      const right = rect.left + grid.clientWidth;
      const bottom = rect.top + grid.clientHeight;
      // 拖到行号、表头或视口外时，选到最近的数据格。
      const target = document.elementFromPoint(
        Math.max(rect.left + 1, first.getBoundingClientRect().left + 1, Math.min(x, right - 1)),
        Math.max(top + 1, data.top + 1, Math.min(y, bottom - 1, data.bottom - 1)),
      );
      const cell = target?.closest<HTMLTableCellElement>("td.result-cell");
      if (cell && body.contains(cell) && cell !== end) {
        end = cell;
        window.getSelection()?.removeAllRanges();
        const point = position(end);
        selection.value = end === anchor ? null : {
          top: Math.min(start.row, point.row),
          bottom: Math.max(start.row, point.row),
          left: Math.min(start.col, point.col),
          right: Math.max(start.col, point.col),
        };
      }

      // 横纵向均由表格滚动，避开吸顶表头。到达边界即停止。
      const oldX = grid.scrollLeft;
      const oldY = grid.scrollTop;
      if (x < rect.left + 12) grid.scrollLeft -= 14;
      else if (x >= right - 12) grid.scrollLeft += 14;
      if (y < top + 12 && data.top < top) grid.scrollTop -= 14;
      else if (y >= bottom - 12 && data.bottom > bottom) grid.scrollTop += 14;
      if (grid.scrollLeft !== oldX || grid.scrollTop !== oldY) {
        frame = requestAnimationFrame(update);
      }
    }

    function move(e: PointerEvent): void {
      x = e.clientX;
      y = e.clientY;
      cancelAnimationFrame(frame);
      update();
    }

    const finish = (): void => {
      cancelAnimationFrame(frame);
      if (selection.value) window.getSelection()?.removeAllRanges();
      anchor.removeEventListener("pointermove", move);
      anchor.removeEventListener("lostpointercapture", finish);
      window.removeEventListener("blur", finish);
      stopDrag = undefined;
    };

    stopDrag = finish;
    anchor.addEventListener("pointermove", move);
    anchor.addEventListener("lostpointercapture", finish);
    window.addEventListener("blur", finish);
  }

  onBeforeUnmount(clearSelection);
  return { selection, startSelection, clearSelection };
}
