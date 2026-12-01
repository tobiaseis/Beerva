// Search text normalising shared by every autocomplete: lower case, no
// accents, and Danish letters folded so "soren" finds "Søren".
export const normalizeSearchText = (text: string) => (
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[øö]/g, 'o')
    .replace(/[æä]/g, 'ae')
    .replace(/å/g, 'a')
);
