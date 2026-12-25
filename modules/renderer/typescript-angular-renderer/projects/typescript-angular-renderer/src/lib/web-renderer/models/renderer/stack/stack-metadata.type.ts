import { StackHighlightTag } from './stack-highlight-tag.type';

export type StackMetaData = {
  defaultColor?: string;
  topColor?: string;
  pushColor?: string;
  popColor?: string;
  highlightTags?: StackHighlightTag[];
  emptyLabel?: string;
  sizeLabel?: string;
};
