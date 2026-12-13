# 배경 음악 출처 (모두 CC0)

OpenGameArt.org에 CC0(퍼블릭 도메인)로 올라온 곡이다. CC0라 출처 표시 의무는 없지만 남겨 둔다.
여러 라이선스를 함께 붙인 곡(★)은 그중 CC0로 쓴다.

## 게임에서 쓰는 곡 (`public/assets/music/`)

낮과 밤에 곡이 번갈아 나온다(같은 곡이 연달아 나오지 않게 섞고, 곡 사이 6~12초 쉼).
동굴에서는 동굴 곡이 나온다(끝나면 6~12초 쉬고 다시). 곡을 틀 수 없는 기기에서만 게임이 만드는 신스 음악이 나온다.

| 파일 | 곡 | 만든 사람 | 언제 |
|---|---|---|---|
| town.mp3 | [Town Theme RPG](https://opengameart.org/content/town-theme-rpg) | cynicmusic | 낮 |
| meadow.mp3 | [Meadow Thoughts](https://opengameart.org/content/meadow-thoughts) | Écrivain | 낮 |
| cider.mp3 | [Apple Cider](https://opengameart.org/content/apple-cider) | Zane Little Music | 낮 |
| november.mp3 | [November Snow](https://opengameart.org/content/november-snow) | cynicmusic | 밤 |
| lost_meadows.mp3 | [Lost in the meadows](https://opengameart.org/content/lost-in-the-meadows) ★ | Augmentality (HaelDB가 올림) | 밤 |
| cave.mp3 | [Cave Theme](https://opengameart.org/content/cave-theme) ★ | Brandon75689 (HaelDB가 올림) | 동굴 |
| silence.mp3 | (0.3초 무음, 직접 만듦) | — | 첫 터치 때 음악 재생기를 깨우는 용도 |

게임용으로 만드는 법: 원본을 받아 곡마다 소리 크기를 −20 LUFS로 맞추고(곡 전체에 같은 크기 조절만),
44.1kHz 스테레오 96kbps mp3로 다시 만든다. 예:
`ffmpeg -i 원본 -map 0:a:0 -map_metadata -1 -af volume=<dB> -ar 44100 -ac 2 -c:a libmp3lame -b:a 96k 결과.mp3`
(<dB>는 `ffmpeg -i 원본 -af ebur128 -f null -`로 잰 크기에서 −20까지의 차이).
게임 안에서는 그 크기의 0.08배(약 −42 LUFS)로 튼다 — `src/client/ambience.ts`의 `TRACK_VOL`.

## 나중에 쓸 곡 (`tools/music/later/`, 지금은 게임에서 안 씀)

| 파일 | 곡 | 만든 사람 | 메모 |
|---|---|---|---|
| long_winter.mp3 | [Long Winter](https://opengameart.org/content/long-winter) | Indieteur | 동굴 콘텐츠를 만들 때 따로 쓰려고 원본 그대로 저장 |
