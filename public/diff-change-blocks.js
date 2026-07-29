export function startsChangeBlock(activeBlock, rowIndex) {
  return !activeBlock || activeBlock.lastRowIndex !== rowIndex - 1;
}
