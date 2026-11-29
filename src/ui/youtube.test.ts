import { describe, expect, it } from 'vitest';
import { extractYouTubeVideoId } from './youtube';

describe('extractYouTubeVideoId', () => {
  const id = 'dQw4w9WgXcQ';

  it.each([
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=example`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`
  ])('extracts the ID from %s', url => {
    expect(extractYouTubeVideoId(url)).toBe(id);
  });

  it.each([
    '',
    'not a URL',
    'https://example.com/watch?v=dQw4w9WgXcQ',
    'javascript://youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ'
  ])('rejects invalid URL %s', url => {
    expect(extractYouTubeVideoId(url)).toBeNull();
  });
});
