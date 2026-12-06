#include <stdio.h>
#include <stdlib.h>
#define W 12
#define H 8
extern void __gcov_dump(void);
extern void __gcov_reset(void);
static int x, y, coin_x, coin_y, score, frame;
static char *board;

static void reset_game(void) {
    free(board);
    board = calloc(W * H + 1, 1); // allocation probe
    if (!board) exit(2);
    x = y = 0;
    coin_x = 3; coin_y = 2;
    score = 0;
}

static void input(char key) {
    if (key == 'a' && x > 0)
        x--; // left movement probe
    if (key == 'd' && x < W - 1)
        x++; // right movement probe
    if (key == 'w' && y > 0) y--;
    if (key == 's' && y < H - 1) y++;
    if (key == 'r') reset_game();
}

static void update(void) {
    if (x == coin_x && y == coin_y) {
        score++; // pickup probe
        coin_x = (coin_x + 5) % W;
        coin_y = (coin_y + 3) % H;
    }
}

static void render(void) {
    for (int i = 0; i < W * H; i++) {
        board[i] = '.'; // pixel probe
    }
    board[coin_y * W + coin_x] = '*';
    board[y * W + x] = '@';
    board[W * H] = 0;
}

int main(void) {
    reset_game();
    int key;
    while ((key = getchar()) != EOF) {
        if (key != '.') input((char)key);
        update();
        render();
        frame++;
        // Publish counters before acknowledging the frame to the host.
        __gcov_dump();
        __gcov_reset();
        printf("{\"board\":\"%s\",\"score\":%d,\"frame\":%d}\n", board, score, frame);
        fflush(stdout);
    }
    free(board);
    return 0;
}
