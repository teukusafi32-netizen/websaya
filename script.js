(() => {
  const boardElement = document.getElementById('board');
  const moveListElement = document.getElementById('move-list');
  const moveCountElement = document.getElementById('move-count');
  const statusElement = document.getElementById('status-message');
  const turnTextElement = document.getElementById('turn-text');
  const turnPieceElement = document.querySelector('.turn-piece');
  const whiteCaption = document.getElementById('white-caption');
  const blackCaption = document.getElementById('black-caption');
  const whiteClock = document.getElementById('white-clock');
  const blackClock = document.getElementById('black-clock');
  const promotionDialog = document.getElementById('promotion-dialog');
  const promotionOptions = document.getElementById('promotion-options');
  const undoButton = document.getElementById('undo');

  const glyphs = {
    w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
    b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
  };
  const pieceNames = { k: 'raja', q: 'menteri', r: 'benteng', b: 'gajah', n: 'kuda', p: 'bidak' };
  const files = 'abcdefgh';

  let board;
  let turn;
  let castling;
  let enPassant;
  let selected = null;
  let selectedMoves = [];
  let lastMove = null;
  let flipped = false;
  let gameOver = false;
  let gameOverMessage = '';
  let pendingPromotion = null;
  let history = [];
  let undoStack = [];

  function initialBoard() {
    const setup = [
      ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'],
      Array(8).fill('p'),
      Array(8).fill(null), Array(8).fill(null), Array(8).fill(null), Array(8).fill(null),
      Array(8).fill('p'),
      ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r']
    ];
    return setup.map((row, r) => row.map((type, c) => {
      if (!type) return null;
      return { type, color: r < 2 ? 'b' : 'w' };
    }));
  }

  function startNewGame() {
    board = initialBoard();
    turn = 'w';
    castling = { wK: true, wQ: true, bK: true, bQ: true };
    enPassant = null;
    selected = null;
    selectedMoves = [];
    lastMove = null;
    gameOver = false;
    gameOverMessage = '';
    pendingPromotion = null;
    history = [];
    undoStack = [];
    promotionDialog.hidden = true;
    render();
  }

  function cloneBoard(source) {
    return source.map(row => row.map(piece => piece ? { ...piece } : null));
  }

  function saveState() {
    undoStack.push({
      board: cloneBoard(board), turn, castling: { ...castling },
      enPassant: enPassant ? { ...enPassant } : null,
      lastMove: lastMove ? { from: { ...lastMove.from }, to: { ...lastMove.to } } : null,
      gameOver, gameOverMessage
    });
  }

  function restoreState(state) {
    board = cloneBoard(state.board);
    turn = state.turn;
    castling = { ...state.castling };
    enPassant = state.enPassant ? { ...state.enPassant } : null;
    lastMove = state.lastMove ? { from: { ...state.lastMove.from }, to: { ...state.lastMove.to } } : null;
    gameOver = state.gameOver;
    gameOverMessage = state.gameOverMessage;
    selected = null;
    selectedMoves = [];
    pendingPromotion = null;
    promotionDialog.hidden = true;
    render();
  }

  function inBounds(row, col) {
    return row >= 0 && row < 8 && col >= 0 && col < 8;
  }

  function squareName(square) {
    return `${files[square.col]}${8 - square.row}`;
  }

  function findKing(color, position = board) {
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const piece = position[row][col];
        if (piece && piece.color === color && piece.type === 'k') return { row, col };
      }
    }
    return null;
  }

  function isSquareAttacked(row, col, byColor, position = board) {
    const pawnDirection = byColor === 'w' ? -1 : 1;
    const pawnRow = row - pawnDirection;
    for (const dc of [-1, 1]) {
      const pawnCol = col - dc;
      if (inBounds(pawnRow, pawnCol)) {
        const piece = position[pawnRow][pawnCol];
        if (piece && piece.color === byColor && piece.type === 'p') return true;
      }
    }

    const knightSteps = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
    for (const [dr, dc] of knightSteps) {
      const r = row + dr, c = col + dc;
      if (inBounds(r, c) && position[r][c]?.color === byColor && position[r][c].type === 'n') return true;
    }

    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const r = row + dr, c = col + dc;
        if (inBounds(r, c) && position[r][c]?.color === byColor && position[r][c].type === 'k') return true;
      }
    }

    const directions = [
      [-1, 0, 'rq'], [1, 0, 'rq'], [0, -1, 'rq'], [0, 1, 'rq'],
      [-1, -1, 'bq'], [-1, 1, 'bq'], [1, -1, 'bq'], [1, 1, 'bq']
    ];
    for (const [dr, dc, attackers] of directions) {
      let r = row + dr, c = col + dc;
      while (inBounds(r, c)) {
        const piece = position[r][c];
        if (piece) {
          if (piece.color === byColor && attackers.includes(piece.type)) return true;
          break;
        }
        r += dr;
        c += dc;
      }
    }
    return false;
  }

  function isInCheck(color, position = board) {
    const king = findKing(color, position);
    return king ? isSquareAttacked(king.row, king.col, color === 'w' ? 'b' : 'w', position) : false;
  }

  function pseudoMovesFrom(row, col) {
    const piece = board[row][col];
    if (!piece) return [];
    const moves = [];
    const add = (toRow, toCol, extra = {}) => {
      if (!inBounds(toRow, toCol)) return;
      const target = board[toRow][toCol];
      if (target && (target.color === piece.color || target.type === 'k')) return;
      moves.push({ from: { row, col }, to: { row: toRow, col: toCol }, ...extra });
    };

    if (piece.type === 'p') {
      const direction = piece.color === 'w' ? -1 : 1;
      const startRow = piece.color === 'w' ? 6 : 1;
      const promotionRow = piece.color === 'w' ? 0 : 7;
      const oneRow = row + direction;
      if (inBounds(oneRow, col) && !board[oneRow][col]) {
        add(oneRow, col, { promotion: oneRow === promotionRow });
        const twoRow = row + direction * 2;
        if (row === startRow && !board[twoRow][col]) add(twoRow, col, { doublePawn: true });
      }
      for (const dc of [-1, 1]) {
        const toRow = row + direction, toCol = col + dc;
        if (!inBounds(toRow, toCol)) continue;
        const target = board[toRow][toCol];
        if (target && target.color !== piece.color && target.type !== 'k') {
          add(toRow, toCol, { capture: true, promotion: toRow === promotionRow });
        } else if (enPassant && enPassant.row === toRow && enPassant.col === toCol) {
          moves.push({ from: { row, col }, to: { row: toRow, col: toCol }, enPassant: true, capture: true });
        }
      }
    } else if (piece.type === 'n') {
      for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) add(row + dr, col + dc);
    } else if (piece.type === 'k') {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) if (dr || dc) add(row + dr, col + dc);
      }
      const homeRow = piece.color === 'w' ? 7 : 0;
      const enemy = piece.color === 'w' ? 'b' : 'w';
      if (row === homeRow && col === 4 && !isSquareAttacked(row, col, enemy)) {
        const kingSide = piece.color === 'w' ? 'wK' : 'bK';
        const queenSide = piece.color === 'w' ? 'wQ' : 'bQ';
        if (castling[kingSide] && !board[homeRow][5] && !board[homeRow][6] &&
            board[homeRow][7]?.type === 'r' && board[homeRow][7].color === piece.color &&
            !isSquareAttacked(homeRow, 5, enemy) && !isSquareAttacked(homeRow, 6, enemy)) {
          moves.push({ from: { row, col }, to: { row: homeRow, col: 6 }, castle: 'king' });
        }
        if (castling[queenSide] && !board[homeRow][1] && !board[homeRow][2] && !board[homeRow][3] &&
            board[homeRow][0]?.type === 'r' && board[homeRow][0].color === piece.color &&
            !isSquareAttacked(homeRow, 3, enemy) && !isSquareAttacked(homeRow, 2, enemy)) {
          moves.push({ from: { row, col }, to: { row: homeRow, col: 2 }, castle: 'queen' });
        }
      }
    } else {
      const directions = [];
      if (piece.type === 'r' || piece.type === 'q') directions.push([-1, 0], [1, 0], [0, -1], [0, 1]);
      if (piece.type === 'b' || piece.type === 'q') directions.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
      for (const [dr, dc] of directions) {
        let r = row + dr, c = col + dc;
        while (inBounds(r, c)) {
          const target = board[r][c];
          if (!target) add(r, c);
          else {
            if (target.color !== piece.color && target.type !== 'k') add(r, c, { capture: true });
            break;
          }
          r += dr;
          c += dc;
        }
      }
    }
    return moves;
  }

  function applyToPosition(position, move, promotionType = 'q') {
    const piece = position[move.from.row][move.from.col];
    position[move.from.row][move.from.col] = null;
    if (move.enPassant) position[move.from.row][move.to.col] = null;
    if (move.castle) {
      const row = move.from.row;
      const rookFrom = move.castle === 'king' ? 7 : 0;
      const rookTo = move.castle === 'king' ? 5 : 3;
      position[row][rookTo] = position[row][rookFrom];
      position[row][rookFrom] = null;
    }
    position[move.to.row][move.to.col] = move.promotion ? { type: promotionType, color: piece.color } : piece;
  }

  function legalMovesFrom(row, col) {
    const piece = board[row][col];
    if (!piece) return [];
    return pseudoMovesFrom(row, col).filter(move => {
      const testBoard = cloneBoard(board);
      applyToPosition(testBoard, move);
      return !isInCheck(piece.color, testBoard);
    });
  }

  function allLegalMoves(color) {
    const moves = [];
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        if (board[row][col]?.color === color) moves.push(...legalMovesFrom(row, col));
      }
    }
    return moves;
  }

  function sanForMove(move, legalBefore) {
    const piece = board[move.from.row][move.from.col];
    if (move.castle === 'king') return 'O-O';
    if (move.castle === 'queen') return 'O-O-O';
    const capture = Boolean(board[move.to.row][move.to.col] || move.enPassant);
    let notation = '';
    if (piece.type !== 'p') {
      notation += piece.type.toUpperCase();
      const alternatives = legalBefore.filter(other =>
        other.from.row !== move.from.row && other.to.row === move.to.row && other.to.col === move.to.col &&
        board[other.from.row][other.from.col]?.type === piece.type
      );
      if (alternatives.length) {
        const sameFile = alternatives.some(other => other.from.col === move.from.col);
        const sameRank = alternatives.some(other => other.from.row === move.from.row);
        if (!sameFile) notation += files[move.from.col];
        else if (!sameRank) notation += String(8 - move.from.row);
        else notation += `${files[move.from.col]}${8 - move.from.row}`;
      }
    } else if (capture) {
      notation += files[move.from.col];
    }
    if (capture) notation += 'x';
    notation += squareName(move.to);
    if (move.promotion) notation += `=${(pendingPromotion?.type || 'Q').toUpperCase()}`;
    return notation;
  }

  function updateCastlingRights(piece, from, captured, to) {
    if (piece.type === 'k') {
      castling[piece.color + 'K'] = false;
      castling[piece.color + 'Q'] = false;
    }
    if (piece.type === 'r') {
      if (from.row === 7 && from.col === 0) castling.wQ = false;
      if (from.row === 7 && from.col === 7) castling.wK = false;
      if (from.row === 0 && from.col === 0) castling.bQ = false;
      if (from.row === 0 && from.col === 7) castling.bK = false;
    }
    if (captured?.type === 'r') {
      if (to.row === 7 && to.col === 0) castling.wQ = false;
      if (to.row === 7 && to.col === 7) castling.wK = false;
      if (to.row === 0 && to.col === 0) castling.bQ = false;
      if (to.row === 0 && to.col === 7) castling.bK = false;
    }
  }

  function finishMove(move, promotionType = 'q') {
    const legalBefore = allLegalMoves(turn);
    const movingPiece = board[move.from.row][move.from.col];
    const captured = move.enPassant ? board[move.from.row][move.to.col] : board[move.to.row][move.to.col];
    let notation = sanForMove(move, legalBefore);
    saveState();
    updateCastlingRights(movingPiece, move.from, captured, move.to);
    board[move.from.row][move.from.col] = null;
    if (move.enPassant) board[move.from.row][move.to.col] = null;
    if (move.castle) {
      const row = move.from.row;
      const rookFrom = move.castle === 'king' ? 7 : 0;
      const rookTo = move.castle === 'king' ? 5 : 3;
      board[row][rookTo] = board[row][rookFrom];
      board[row][rookFrom] = null;
    }
    board[move.to.row][move.to.col] = move.promotion ? { type: promotionType, color: movingPiece.color } : movingPiece;
    enPassant = move.doublePawn ? { row: (move.from.row + move.to.row) / 2, col: move.from.col } : null;
    lastMove = { from: { ...move.from }, to: { ...move.to } };
    turn = turn === 'w' ? 'b' : 'w';
    selected = null;
    selectedMoves = [];
    pendingPromotion = null;
    promotionDialog.hidden = true;

    const check = isInCheck(turn);
    const replies = allLegalMoves(turn);
    gameOver = replies.length === 0;
    if (gameOver && check) {
      notation += '#';
      gameOverMessage = `Skakmat! ${turn === 'w' ? 'Hitam' : 'Putih'} menang.`;
    } else if (gameOver) {
      notation += '½–½';
      gameOverMessage = 'Remis: tidak ada langkah legal (pat).';
    } else {
      if (check) notation += '+';
      gameOverMessage = '';
    }
    history.push({ color: movingPiece.color, notation });
    render();
  }

  function chooseSquare(row, col) {
    if (gameOver || pendingPromotion) return;
    const piece = board[row][col];
    if (selected) {
      const move = selectedMoves.find(candidate => candidate.to.row === row && candidate.to.col === col);
      if (move) {
        if (move.promotion) openPromotion(move);
        else finishMove(move);
        return;
      }
      if (piece?.color === turn) {
        selected = { row, col };
        selectedMoves = legalMovesFrom(row, col);
      } else {
        selected = null;
        selectedMoves = [];
      }
    } else if (piece?.color === turn) {
      selected = { row, col };
      selectedMoves = legalMovesFrom(row, col);
    }
    render();
  }

  function openPromotion(move) {
    pendingPromotion = move;
    promotionOptions.replaceChildren();
    for (const type of ['q', 'r', 'b', 'n']) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = glyphs[turn][type];
      button.setAttribute('aria-label', `Promosi menjadi ${pieceNames[type]}`);
      button.addEventListener('click', () => finishMove(move, type));
      promotionOptions.append(button);
    }
    promotionDialog.hidden = false;
    promotionOptions.querySelector('button')?.focus();
  }

  function renderBoard() {
    boardElement.replaceChildren();
    const checkedKing = isInCheck(turn) ? findKing(turn) : null;
    for (let viewRow = 0; viewRow < 8; viewRow++) {
      for (let viewCol = 0; viewCol < 8; viewCol++) {
        const row = flipped ? 7 - viewRow : viewRow;
        const col = flipped ? 7 - viewCol : viewCol;
        const square = document.createElement('button');
        square.type = 'button';
        square.className = `square ${(row + col) % 2 === 0 ? 'light' : 'dark'}`;
        square.dataset.row = row;
        square.dataset.col = col;
        square.setAttribute('role', 'gridcell');
        const piece = board[row][col];
        square.setAttribute('aria-label', `${squareName({ row, col })}${piece ? `, ${piece.color === 'w' ? 'putih' : 'hitam'} ${pieceNames[piece.type]}` : ', kosong'}`);
        if (selected?.row === row && selected?.col === col) {
          square.classList.add('selected');
          square.setAttribute('aria-selected', 'true');
        }
        if (lastMove && ((lastMove.from.row === row && lastMove.from.col === col) || (lastMove.to.row === row && lastMove.to.col === col))) square.classList.add('last-move');
        if (checkedKing?.row === row && checkedKing?.col === col) square.classList.add('check');
        const move = selectedMoves.find(candidate => candidate.to.row === row && candidate.to.col === col);
        if (move) square.classList.add(board[row][col] || move.enPassant ? 'legal-capture' : 'legal-move');
        if (piece) {
          const pieceElement = document.createElement('span');
          pieceElement.className = `piece ${piece.color === 'w' ? 'white-piece' : 'black-piece'}`;
          pieceElement.textContent = glyphs[piece.color][piece.type];
          pieceElement.setAttribute('aria-hidden', 'true');
          square.append(pieceElement);
        }
        boardElement.append(square);
      }
    }
  }

  function renderHistory() {
    moveCountElement.textContent = `${history.length} langkah`;
    if (!history.length) {
      moveListElement.innerHTML = '<div class="empty-history"><span>♙</span><p>Langkah akan muncul di sini.</p></div>';
      return;
    }
    moveListElement.replaceChildren();
    for (let index = 0; index < history.length; index += 2) {
      const row = document.createElement('div');
      row.className = 'move-row';
      const number = document.createElement('span');
      number.className = 'move-number';
      number.textContent = `${Math.floor(index / 2) + 1}.`;
      const white = document.createElement('span');
      white.textContent = history[index]?.notation || '';
      const black = document.createElement('span');
      black.textContent = history[index + 1]?.notation || '';
      row.append(number, white, black);
      moveListElement.append(row);
    }
    moveListElement.scrollTop = moveListElement.scrollHeight;
  }

  function renderStatus() {
    const side = turn === 'w' ? 'Putih' : 'Hitam';
    const checked = isInCheck(turn);
    if (gameOver) {
      statusElement.textContent = gameOverMessage;
      turnTextElement.textContent = gameOverMessage;
      turnPieceElement.textContent = '♟';
      whiteCaption.textContent = gameOverMessage;
      blackCaption.textContent = gameOverMessage;
    } else {
      turnTextElement.textContent = `${side} melangkah`;
      turnPieceElement.textContent = turn === 'w' ? '♔' : '♚';
      whiteCaption.textContent = turn === 'w' ? 'Giliran Anda' : 'Menunggu giliran';
      blackCaption.textContent = turn === 'b' ? 'Giliran hitam' : 'Menunggu giliran';
      statusElement.textContent = checked
        ? `${side} sedang skak. Cari langkah untuk menyelamatkan raja.`
        : selected
          ? `${selectedMoves.length} langkah legal tersedia untuk ${pieceNames[board[selected.row][selected.col].type]}.`
          : 'Pilih bidak untuk melihat langkah yang tersedia.';
    }
    whiteClock.classList.toggle('active-clock', !gameOver && turn === 'w');
    blackClock.classList.toggle('active-clock', !gameOver && turn === 'b');
    undoButton.disabled = undoStack.length === 0 || Boolean(pendingPromotion);
  }

  function render() {
    renderBoard();
    renderHistory();
    renderStatus();
  }

  boardElement.addEventListener('click', event => {
    const square = event.target.closest('button[data-row][data-col]');
    if (!square) return;
    chooseSquare(Number(square.dataset.row), Number(square.dataset.col));
  });

  document.getElementById('new-game').addEventListener('click', startNewGame);
  document.getElementById('flip').addEventListener('click', () => {
    flipped = !flipped;
    renderBoard();
  });
  undoButton.addEventListener('click', () => {
    if (!undoStack.length || pendingPromotion) return;
    const previous = undoStack.pop();
    history.pop();
    restoreState(previous);
  });

  startNewGame();
})();
