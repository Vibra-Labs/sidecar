import { toCSV } from '../../utils/csv';

describe('toCSV', () => {
  it('keeps multi-line post text in one quoted cell', () => {
    const csv = toCSV([{ Text: 'line one\nline two, with comma "quoted"', Likes: 3 }]);
    expect(csv).toBe('Text,Likes\n"line one\nline two, with comma ""quoted""",3');
  });

  it.each(['=HYPERLINK("http://evil")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd'])(
    'neutralises spreadsheet formula injection in %j',
    (value) => {
      const [, cell] = toCSV([{ Text: value }]).split('\n');
      expect(cell.replace(/^"/, '').startsWith("'")).toBe(true);
    }
  );

  it('leaves real numbers (including negatives) and empty values alone', () => {
    expect(toCSV([{ A: -5, B: 0, C: null, D: undefined }])).toBe('A,B,C,D\n-5,0,,');
  });

  it('returns an empty string for no rows', () => {
    expect(toCSV([])).toBe('');
  });
});
