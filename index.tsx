
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import ReactDOM from 'react-dom/client';
import { GoogleGenAI, Type } from "@google/genai";

const API_KEY = import.meta.env.VITE_API_KEY;

// --- Helper Functions and Initial Data ---

type CellData = {
  value: number | null;
  isGiven: boolean;
  notes: Set<number>;
  isError: boolean;
};

type Board = CellData[][];
type Position = { row: number; col: number } | null;
type Difficulty = 'easy' | 'medium' | 'hard';

const createEmptyBoard = (): Board => {
  return Array(9).fill(null).map(() => 
    Array(9).fill(null).map(() => ({
      value: null,
      isGiven: false,
      notes: new Set<number>(),
      isError: false,
    }))
  );
}

const createBoardFromPuzzle = (puzzle: number[][]): Board => {
  return puzzle.map(row =>
    row.map(value => ({
      value: value === 0 ? null : value,
      isGiven: value !== 0,
      notes: new Set<number>(),
      isError: false,
    }))
  );
};

const ai = new GoogleGenAI({ apiKey: API_KEY });

// --- React Components ---

const App: React.FC = () => {
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [board, setBoard] = useState<Board>(createEmptyBoard());
  const [selectedCell, setSelectedCell] = useState<Position>(null);
  const [isNotesMode, setNotesMode] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [message, setMessage] = useState<string>('');
  const [lives, setLives] = useState<number>(3);
  const [gameOver, setGameOver] = useState<boolean>(false);
  const [hintedCell, setHintedCell] = useState<Position>(null);

  const completedNumbers = useMemo(() => {
    const counts: Map<number, number> = new Map();
    const errors: Map<number, boolean> = new Map();

    for (let i = 1; i <= 9; i++) {
        counts.set(i, 0);
        errors.set(i, false);
    }

    board.forEach(row => {
        row.forEach(cell => {
            if (cell.value) {
                counts.set(cell.value, (counts.get(cell.value) ?? 0) + 1);
                if (cell.isError) {
                    errors.set(cell.value, true);
                }
            }
        });
    });

    const completed = new Set<number>();
    for (let i = 1; i <= 9; i++) {
        if (counts.get(i) === 9 && !errors.get(i)) {
            completed.add(i);
        }
    }
    return completed;
  }, [board]);

  const validateBoard = useCallback((currentBoard: Board): Board => {
    const newBoard = currentBoard.map(row =>
      row.map(cell => ({ ...cell, notes: new Set(cell.notes), isError: false }))
    );

    const checkDuplicates = (arr: (CellData & { row: number; col: number })[]) => {
        const seen = new Map<number, Position[]>();
        arr.forEach((cell) => {
            if (cell.value) {
                if (!seen.has(cell.value)) {
                    seen.set(cell.value, []);
                }
                seen.get(cell.value)!.push({row: cell.row, col: cell.col});
            }
        });

        for (const [_, positions] of seen) {
            if (positions.length > 1) {
                positions.forEach(pos => {
                    newBoard[pos.row][pos.col].isError = true;
                });
            }
        }
    };
    
    const boardWithPos = newBoard.map((row, r) => row.map((cell, c) => ({...cell, row:r, col:c})));

    for (let i = 0; i < 9; i++) {
      checkDuplicates(boardWithPos[i]); // Check rows
      checkDuplicates(boardWithPos.map(r => r[i])); // Check columns
    }

    for (let boxRow = 0; boxRow < 9; boxRow += 3) {
      for (let boxCol = 0; boxCol < 9; boxCol += 3) {
        const square: (CellData & { row: number; col: number; })[] = [];
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) {
            square.push(boardWithPos[boxRow + r][boxCol + c]);
          }
        }
        checkDuplicates(square);
      }
    }

    return newBoard;
  }, []);
  
  const startNewGame = useCallback(async (level: Difficulty) => {
    setIsLoading(true);
    setMessage(`Generiere neues ${level} Rätsel...`);
    setDifficulty(level);
    setGameOver(false);

    const prompt = `Generate a new Sudoku puzzle with ${level} difficulty. Return it as a JSON object with a "puzzle" key, which is a 9x9 array of numbers. Use 0 for empty cells.`;
    
    try {
        const response = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: prompt,
            config: {
                responseMimeType: "application/json",
                responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                        puzzle: {
                            type: Type.ARRAY,
                            description: "A 9x9 array representing the Sudoku board.",
                            items: {
                                type: Type.ARRAY,
                                items: { type: Type.INTEGER }
                            }
                        }
                    }
                }
            }
        });

        const { puzzle } = JSON.parse(response.text) as { puzzle: number[][] };
        if (puzzle && puzzle.length === 9 && puzzle.every(row => row.length === 9)) {
            setBoard(createBoardFromPuzzle(puzzle));
            setSelectedCell(null);
            setMessage('');
            setLives(3);
        } else {
            throw new Error("Invalid puzzle format from AI");
        }
    } catch (error) {
        console.error("AI Puzzle Generation Error:", error);
        setMessage('Fehler beim Erstellen des Rätsels.');
        setGameOver(true);
    } finally {
        setIsLoading(false);
    }
  }, []);
  
  useEffect(() => {
    startNewGame(difficulty);
  }, []); // Run once on initial mount


  useEffect(() => {
    if (gameOver || isLoading) return;

    const isFull = board.every(row => row.every(cell => cell.value !== null));
    if (!isFull) return;

    const hasErrors = board.some(row => row.some(cell => cell.isError));
    if (!hasErrors) {
        setMessage('Herzlichen Glückwunsch! Du hast es geschafft!');
        setGameOver(true); // Disable controls during transition
        setTimeout(() => {
            startNewGame(difficulty);
        }, 3000);
    }
  }, [board, gameOver, isLoading, difficulty, startNewGame]);


  const handleCellSelect = (row: number, col: number) => {
    if (gameOver || isLoading) return;
    setSelectedCell({ row, col });
  };
  
  const checkForMistake = useCallback((currentBoard: Board, r: number, c: number, num: number): boolean => {
    // Check row and column
    for (let i = 0; i < 9; i++) {
        if (currentBoard[r][i].value === num) return true;
        if (currentBoard[i][c].value === num) return true;
    }
    // Check 3x3 box
    const boxRowStart = Math.floor(r / 3) * 3;
    const boxColStart = Math.floor(c / 3) * 3;
    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            if (currentBoard[boxRowStart + i][boxColStart + j].value === num) return true;
        }
    }
    return false;
  }, []);

  const handleNumberInput = (num: number) => {
    if (!selectedCell || gameOver || isLoading) return;
    const { row, col } = selectedCell;
    const cell = board[row][col];
    if (cell.isGiven) return;

    setBoard(prevBoard => {
      const newBoard = prevBoard.map(r =>
        r.map(c => ({ ...c, notes: new Set(c.notes) }))
      );
      const targetCell = newBoard[row][col];

      if (isNotesMode) {
        const notes = targetCell.notes;
        if (notes.has(num)) {
          notes.delete(num);
        } else {
          notes.add(num);
        }
        targetCell.value = null;
      } else {
        if (targetCell.value !== num) {
            const isMistake = checkForMistake(prevBoard, row, col, num);
            if(isMistake) {
                setLives(prevLives => {
                    const newLives = prevLives - 1;
                    if (newLives <= 0) {
                        setGameOver(true);
                        setMessage('Game Over!');
                    }
                    return newLives;
                });
            }
        }
        targetCell.value = targetCell.value === num ? null : num;
        targetCell.notes = new Set<number>();
      }
      return validateBoard(newBoard);
    });
  };

  const handleErase = () => {
    if (!selectedCell || gameOver || isLoading) return;
    const { row, col } = selectedCell;
    const cell = board[row][col];
    if (cell.isGiven) return;

    setBoard(prevBoard => {
      const newBoard = prevBoard.map(r =>
        r.map(c => ({ ...c, notes: new Set(c.notes) }))
      );
      newBoard[row][col].value = null;
      newBoard[row][col].notes = new Set<number>();
      return validateBoard(newBoard);
    });
  };

  const handleHint = async () => {
    if (gameOver || isLoading) return;
    setIsLoading(true);
    setMessage('Die KI sucht einen Tipp...');
    
    const puzzleString = board.map(row => 
        row.map(cell => cell.value || 0).join('')
    ).join('\n');
    
    const prompt = `You are a Sudoku expert. Find a single valid number for one of the empty cells (marked with '0') in the following Sudoku puzzle. Provide the row index (0-8), column index (0-8), and the number (1-9) for that single cell. Return it in JSON format. Do not add any commentary.
Puzzle:
${puzzleString}`;
    
    try {
        const response = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: prompt,
            config: {
                responseMimeType: "application/json",
                responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                        hint: {
                            type: Type.OBJECT,
                            properties: {
                                row: { type: Type.INTEGER, description: "Row index (0-8) of the cell for the hint." },
                                col: { type: Type.INTEGER, description: "Column index (0-8) of the cell for the hint." },
                                value: { type: Type.INTEGER, description: "The correct number (1-9) for the cell." }
                            }
                        }
                    }
                }
            }
        });

        const { hint } = JSON.parse(response.text) as { hint: { row: number, col: number, value: number } };
        
        if (hint && hint.row !== undefined && hint.col !== undefined && hint.value !== undefined) {
             setBoard(prevBoard => {
              const newBoard = prevBoard.map(r =>
                r.map(c => ({ ...c, notes: new Set(c.notes) }))
              );
              if (newBoard[hint.row] && newBoard[hint.row][hint.col] && !newBoard[hint.row][hint.col].isGiven) {
                newBoard[hint.row][hint.col].value = hint.value;
                newBoard[hint.row][hint.col].notes = new Set<number>();
              }
              return validateBoard(newBoard);
            });
            setHintedCell({ row: hint.row, col: hint.col });
            setTimeout(() => setHintedCell(null), 2000);
            setMessage('Tipp erhalten!');
        } else {
            throw new Error("Invalid format from AI");
        }

    } catch (error) {
        console.error("AI Error:", error);
        setMessage('Fehler bei der KI-Anfrage.');
    } finally {
        setIsLoading(false);
        setTimeout(() => setMessage(''), 3000);
    }
  };


  return (
    <div className="app-container">
      <header className="header">
        <h1>AI Sudoku</h1>
        <p>Löse das Rätsel oder lass die KI helfen</p>
        <Lives count={lives} />
      </header>
      
      <SudokuBoard 
        board={board}
        selectedCell={selectedCell}
        onCellSelect={handleCellSelect}
        gameOver={gameOver || isLoading}
        hintedCell={hintedCell}
      />

      <div className="message-area">
        {isLoading && !message.includes('Glückwunsch') ? <div className="spinner"></div> : <span>{message}</span>}
      </div>
      
      <div className="difficulty-controls">
        {(['easy', 'medium', 'hard'] as Difficulty[]).map(level => (
            <button key={level} 
                className={`control-button difficulty-button ${difficulty === level ? 'active' : ''}`}
                onClick={() => startNewGame(level)}
                disabled={isLoading}>
                {level.charAt(0).toUpperCase() + level.slice(1)}
            </button>
        ))}
      </div>

      <div className="game-controls">
        <div className="numpad">
          {Array.from({ length: 9 }, (_, i) => i + 1).map(num => (
            <button key={num} className="control-button" onClick={() => handleNumberInput(num)} disabled={isLoading || gameOver || completedNumbers.has(num)}>
              {num}
            </button>
          ))}
          <button className={`control-button ${isNotesMode ? 'active' : ''}`} onClick={() => setNotesMode(!isNotesMode)} disabled={isLoading || gameOver}>
            Notiz
          </button>
        </div>
        <div className="action-buttons">
            <button className="control-button" onClick={handleErase} disabled={isLoading || gameOver}>Löschen</button>
            <button className="control-button" onClick={() => startNewGame(difficulty)} disabled={isLoading}>Neues Spiel</button>
        </div>
        <button className="control-button hint-button" onClick={handleHint} disabled={isLoading || gameOver}>
            KI-Tipp
        </button>
      </div>
    </div>
  );
};

const SudokuBoard: React.FC<{
  board: Board;
  selectedCell: Position;
  onCellSelect: (row: number, col: number) => void;
  gameOver: boolean;
  hintedCell: Position;
}> = ({ board, selectedCell, onCellSelect, gameOver, hintedCell }) => {
  
    const selectedValue = selectedCell ? board[selectedCell.row][selectedCell.col].value : null;

    // Find all cells that have the same number as the selected one.
    const peerCellPositions: { row: number, col: number }[] = [];
    if (selectedValue && selectedCell) {
        board.forEach((row, rIdx) => {
            row.forEach((cell, cIdx) => {
                if (cell.value === selectedValue) {
                    peerCellPositions.push({ row: rIdx, col: cIdx });
                }
            });
        });
    }

    return (
        <div className={`sudoku-board ${gameOver ? 'game-over' : ''}`}>
        {board.map((row, rIdx) => 
            row.map((cell, cIdx) => {
            const isSelected = selectedCell && selectedCell.row === rIdx && selectedCell.col === cIdx;
            const isHinted = hintedCell && hintedCell.row === rIdx && hintedCell.col === cIdx;
            
            let isGenerallyHighlighted = false;
            if (selectedCell) {
                // Check if the cell is in the 3x3 box of the selected cell
                const selectedBoxRowStart = Math.floor(selectedCell.row / 3) * 3;
                const selectedBoxColStart = Math.floor(selectedCell.col / 3) * 3;
                const isInSelectedBox = (
                rIdx >= selectedBoxRowStart && rIdx < selectedBoxRowStart + 3 &&
                cIdx >= selectedBoxColStart && cIdx < selectedBoxColStart + 3
                );

                // Check if the cell is in the row or column of any peer cell
                const isInPeerRowOrCol = peerCellPositions.some(pos => pos.row === rIdx || pos.col === cIdx);

                if (isInSelectedBox || isInPeerRowOrCol) {
                isGenerallyHighlighted = true;
                }
            }
            
            const isSameNumber = selectedValue && cell.value === selectedValue && cell.value !== null;

            const className = `cell 
                ${cell.isGiven ? 'given' : 'user-input'}
                ${cell.isError ? 'error' : ''}
                ${isSelected ? 'selected' : ''}
                ${!isSelected && isGenerallyHighlighted ? 'highlight-row-col' : ''}
                ${!isSelected && isSameNumber ? 'highlight-same-number' : ''}
                ${isHinted ? 'hinted' : ''}
            `;

            return (
                <button key={`${rIdx}-${cIdx}`} className={className} onClick={() => onCellSelect(rIdx, cIdx)} disabled={gameOver}>
                {cell.value ? (
                    <span>{cell.value}</span>
                ) : (
                    <NotesGrid notes={cell.notes} />
                )}
                </button>
            );
            })
        )}
        </div>
    );
};

const NotesGrid: React.FC<{ notes: Set<number> }> = ({ notes }) => {
    if (notes.size === 0) return null;
    return (
        <div className="notes-grid">
            {Array.from({length: 9}, (_, i) => i + 1).map(num => (
                <div key={num}>{notes.has(num) ? num : ''}</div>
            ))}
        </div>
    );
}

const Lives: React.FC<{ count: number }> = ({ count }) => (
    <div className="lives-container">
        {Array.from({ length: 3 }, (_, i) => (
            <span key={i} className={`heart ${i >= count ? 'lost' : ''}`}>❤️</span>
        ))}
    </div>
);

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
root.render(<App />);
