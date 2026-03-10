import React, { useState, useMemo, useEffect } from 'react';
import { db } from './firebase';
import { 
  collection, 
  doc, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  setDoc,
  getDoc 
} from 'firebase/firestore';

const DEFAULT_SETTINGS = {
  returnPoint: 30000,
  oka: 20000,
  startingPoint: 25000,
  playerCount: 4,
  uma: { 1: 10, 2: 5, 3: -5, 4: -10 },
  gameLengthMultiplier: { '동장': 1, '남장': 2, '서장': 3, '전장': 4 },
  gameCountMultiplier: { '동장': 0.5, '남장': 1, '서장': 1.5, '전장': 2 }
};

export default function App() {
  const [games, setGames] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [activeTab, setActiveTab] = useState('ranking');
  const [showAddGame, setShowAddGame] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [editingName, setEditingName] = useState(null);
  const [notification, setNotification] = useState(null);
  const [selectedMonth, setSelectedMonth] = useState('current');
  const [loading, setLoading] = useState(true);
  const [newGame, setNewGame] = useState({
    date: new Date().toISOString().split('T')[0],
    length: '남장',
    players: [
      { name: '', diff: '' },
      { name: '', diff: '' },
      { name: '', diff: '' },
      { name: '', diff: '' },
    ]
  });

  // Firebase에서 실시간으로 games 불러오기
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'games'), (snapshot) => {
      const gamesData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setGames(gamesData);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Firebase에서 settings 불러오기
  useEffect(() => {
    const unsubscribe = onSnapshot(doc(db, 'config', 'settings'), (docSnap) => {
      if (docSnap.exists()) {
        setSettings({ ...DEFAULT_SETTINGS, ...docSnap.data() });
      }
    });
    return () => unsubscribe();
  }, []);

  // settings 변경시 Firebase에 저장
  const updateSettings = async (newSettings) => {
    setSettings(newSettings);
    try {
      await setDoc(doc(db, 'config', 'settings'), newSettings);
    } catch (error) {
      console.error('Settings save error:', error);
    }
  };

  const getCurrentMonth = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  };

  const availableMonths = useMemo(() => {
    const months = new Set();
    games.forEach(game => {
      const month = game.date.substring(0, 7);
      months.add(month);
    });
    return Array.from(months).sort().reverse();
  }, [games]);

  const filteredGames = useMemo(() => {
    if (selectedMonth === 'all') return games;
    const targetMonth = selectedMonth === 'current' ? getCurrentMonth() : selectedMonth;
    return games.filter(game => game.date.startsWith(targetMonth));
  }, [games, selectedMonth]);

  const showNotification = (message, type = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 3000);
  };

  const newGameValidation = useMemo(() => {
    const total = newGame.players.reduce((sum, p) => sum + (parseInt(p.diff) || 0), 0);
    return { total, isValid: total === 0 };
  }, [newGame.players]);

  const expectedTotal = settings.startingPoint * settings.playerCount;
  
  const invalidGames = useMemo(() => {
    return filteredGames.filter(game => {
      const total = game.players.reduce((sum, p) => sum + p.score, 0);
      return total !== expectedTotal;
    });
  }, [filteredGames, expectedTotal]);

  const playerStats = useMemo(() => {
    const stats = {};
    
    filteredGames.forEach(game => {
      const lengthMult = settings.gameLengthMultiplier[game.length];
      const countMult = settings.gameCountMultiplier[game.length];
      const fourthPlaceScore = game.players.find(p => p.rank === 4)?.score || 0;
      
      game.players.forEach(player => {
        if (!player.name) return;
        if (!stats[player.name]) {
          stats[player.name] = {
            name: player.name,
            totalScore: 0,
            gameCount: 0,
            rank1: 0, rank2: 0, rank3: 0, rank4: 0,
            plusCount: 0,
            minus2Count: 0,
            plus3Count: 0,
            tobiCount: 0,
            tobi3Count: 0,
            rawGameCount: 0,
          };
        }
        
        const s = stats[player.name];
        const diff = player.score - settings.returnPoint;
        
        let gameScore = diff / 1000;
        if (player.rank === 1) gameScore += settings.oka / 1000;
        gameScore += settings.uma[player.rank] * lengthMult;
        
        s.totalScore += gameScore;
        s.gameCount += countMult;
        s.rawGameCount += 1;
        s[`rank${player.rank}`] += 1;
        
        if (diff >= 0) s.plusCount += 1;
        if (player.rank === 2 && diff < 0) s.minus2Count += 1;
        if (player.rank === 3 && diff >= 0) s.plus3Count += 1;
        if (player.score < 0) s.tobiCount += 1;
        if (player.rank === 3 && fourthPlaceScore < 0) s.tobi3Count += 1;
      });
    });

    const positiveScoreSum = Object.values(stats)
      .filter(s => s.totalScore > 0)
      .reduce((sum, s) => sum + s.totalScore, 0);
    
    Object.values(stats).forEach(s => {
      const total = s.rawGameCount || 1;
      s.rank1Pct = (s.rank1 / total * 100).toFixed(1);
      s.rank12Pct = ((s.rank1 + s.rank2) / total * 100).toFixed(1);
      s.plusPct = (s.plusCount / total * 100).toFixed(1);
      s.minus2Pct = (s.minus2Count / total * 100).toFixed(1);
      s.plus3Pct = (s.plus3Count / total * 100).toFixed(1);
      s.rank4Pct = (s.rank4 / total * 100).toFixed(1);
      s.avgRank = ((s.rank1 * 1 + s.rank2 * 2 + s.rank3 * 3 + s.rank4 * 4) / total).toFixed(2);
      s.tobiPct = (s.tobiCount / total * 100).toFixed(1);
      s.tobi3Pct = (s.tobi3Count / total * 100).toFixed(1);
      s.scorePct = positiveScoreSum > 0 && s.totalScore > 0 
        ? (s.totalScore / positiveScoreSum * 100).toFixed(1) 
        : '0.0';
    });
    
    return Object.values(stats).sort((a, b) => b.totalScore - a.totalScore);
  }, [filteredGames, settings]);

  // Firebase에 대국 추가
  const handleAddGame = async (forceAdd = false) => {
    if (!forceAdd && !newGameValidation.isValid) return;

    const playersWithScore = newGame.players.map((p, i) => ({
      ...p,
      score: settings.startingPoint + (parseInt(p.diff) || 0),
      originalIndex: i
    }));

    const sortedPlayers = [...playersWithScore]
      .sort((a, b) => b.score - a.score)
      .map((p, i) => ({ ...p, rank: i + 1 }));
    
    const finalPlayers = playersWithScore.map((p, i) => {
      const sorted = sortedPlayers.find(sp => sp.originalIndex === i);
      return { 
        name: p.name, 
        score: p.score,
        diff: parseInt(newGame.players[i].diff) || 0,
        rank: sorted.rank 
      };
    });

    try {
      await addDoc(collection(db, 'games'), {
        date: newGame.date,
        length: newGame.length,
        players: finalPlayers,
        createdAt: new Date().toISOString()
      });

      setShowAddGame(false);
      setNewGame({
        date: new Date().toISOString().split('T')[0],
        length: '남장',
        players: [
          { name: '', diff: '' },
          { name: '', diff: '' },
          { name: '', diff: '' },
          { name: '', diff: '' },
        ]
      });
      showNotification('대국이 추가되었습니다!');
    } catch (error) {
      showNotification('저장 실패: ' + error.message, 'error');
    }
  };

  // Firebase에서 대국 삭제
  const handleDeleteGame = async (gameId) => {
    try {
      await deleteDoc(doc(db, 'games', gameId));
      setDeleteConfirm(null);
      showNotification('대국이 삭제되었습니다.');
    } catch (error) {
      showNotification('삭제 실패: ' + error.message, 'error');
    }
  };

  // Firebase에서 이름 수정
  const handleSaveName = async () => {
    if (!editingName) return;
    const { gameId, playerIndex, value } = editingName;
    
    const game = games.find(g => g.id === gameId);
    if (!game) return;

    const newPlayers = [...game.players];
    newPlayers[playerIndex] = { ...newPlayers[playerIndex], name: value };

    try {
      await updateDoc(doc(db, 'games', gameId), { players: newPlayers });
      setEditingName(null);
      showNotification('이름이 수정되었습니다.');
    } catch (error) {
      showNotification('수정 실패: ' + error.message, 'error');
    }
  };

  const formatDiff = (diff) => {
    if (diff >= 0) return `+${diff.toLocaleString()}`;
    return diff.toLocaleString();
  };

  const formatMonth = (monthStr) => {
    if (monthStr === 'all') return '전체';
    if (monthStr === 'current') return '이번달';
    const [year, month] = monthStr.split('-');
    return `${year}년 ${parseInt(month)}월`;
  };

  const exportGamesCSV = () => {
    const headers = ['날짜', '대국길이', '1위이름', '1위점수', '2위이름', '2위점수', '3위이름', '3위점수', '4위이름', '4위점수', '검증'];
    const rows = filteredGames.map(game => {
      const sorted = [...game.players].sort((a, b) => a.rank - b.rank);
      const diffTotal = sorted.reduce((sum, p) => sum + (p.diff || (p.score - settings.startingPoint)), 0);
      return [
        game.date,
        game.length,
        ...sorted.flatMap(p => [p.name, p.diff !== undefined ? formatDiff(p.diff) : formatDiff(p.score - settings.startingPoint)]),
        diffTotal === 0 ? 'OK' : 'ERROR'
      ].join(',');
    });
    
    const csv = [headers.join(','), ...rows].join('\n');
    downloadFile(csv, `mahjong-games-${selectedMonth}.csv`, 'text/csv');
    showNotification('CSV 파일이 다운로드되었습니다!');
  };

  const exportRankingCSV = () => {
    const headers = ['순위', '이름', '승점', '승점%', '1%', '12%', '+%', '-2%', '+3%', '4%', '토비%', '토비시3%', '1위', '2위', '3위', '4위', '순위%', '국수'];
    const rows = playerStats.map((p, idx) => [
      idx + 1,
      p.name,
      p.totalScore.toFixed(1),
      p.scorePct,
      p.rank1Pct,
      p.rank12Pct,
      p.plusPct,
      p.minus2Pct,
      p.plus3Pct,
      p.rank4Pct,
      p.tobiPct,
      p.tobi3Pct,
      p.rank1,
      p.rank2,
      p.rank3,
      p.rank4,
      p.avgRank,
      p.gameCount
    ].join(','));
    
    const csv = [headers.join(','), ...rows].join('\n');
    downloadFile(csv, `mahjong-ranking-${selectedMonth}.csv`, 'text/csv');
    showNotification('순위표 CSV가 다운로드되었습니다!');
  };

  const exportJSON = () => {
    const data = JSON.stringify({ games, settings, exportedAt: new Date().toISOString() }, null, 2);
    downloadFile(data, 'mahjong-backup.json', 'application/json');
    showNotification('백업 파일이 다운로드되었습니다!');
  };

  const importJSON = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const data = JSON.parse(event.target?.result);
        if (data.games) {
          // 기존 games 삭제하고 새로 추가
          for (const game of data.games) {
            const { id, ...gameData } = game;
            await addDoc(collection(db, 'games'), gameData);
          }
          if (data.settings) {
            await setDoc(doc(db, 'config', 'settings'), data.settings);
          }
          showNotification(`${data.games.length}개 대국이 복원되었습니다!`);
        }
      } catch (err) {
        showNotification('파일을 읽을 수 없습니다.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const downloadFile = (content, filename, type) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const clearAllData = async () => {
    if (window.confirm('모든 데이터를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.')) {
      try {
        for (const game of games) {
          await deleteDoc(doc(db, 'games', game.id));
        }
        showNotification('모든 데이터가 삭제되었습니다.');
      } catch (error) {
        showNotification('삭제 실패: ' + error.message, 'error');
      }
    }
  };

  const getGameDiffTotal = (game) => {
    return game.players.reduce((sum, p) => sum + (p.diff !== undefined ? p.diff : (p.score - settings.startingPoint)), 0);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-900 text-gray-100 flex items-center justify-center">
        <div className="text-center">
          <div className="text-4xl mb-4">🀄</div>
          <div className="text-xl">로딩 중...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-900 text-gray-100 p-4">
      <div className="max-w-7xl mx-auto">
        {notification && (
          <div className={`fixed top-4 right-4 px-4 py-2 rounded-lg shadow-lg z-50 ${
            notification.type === 'error' ? 'bg-red-600' : 'bg-orange-600'
          }`}>
            {notification.message}
          </div>
        )}

        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-orange-400">홍쓰 마작</h1>
          <p className="text-gray-400 text-sm mt-1">
            {formatMonth(selectedMonth)} • {filteredGames.length}국 • {playerStats.length}명
            {invalidGames.length > 0 && (
              <span className="text-red-400 ml-2">
                ⚠️ 점수 오류 {invalidGames.length}건
              </span>
            )}
          </p>
        </div>

        <div className="flex gap-2 mb-4 text-sm flex-wrap">
          {['ranking', 'games', 'settings', 'backup'].map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1.5 rounded-lg font-medium transition ${
                activeTab === tab 
                  ? 'bg-orange-600 text-white' 
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
            >
              {tab === 'ranking' ? '순위표' : tab === 'games' ? '대국기록' : tab === 'settings' ? '설정' : '백업'}
              {tab === 'games' && invalidGames.length > 0 && (
                <span className="ml-1 bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full">
                  {invalidGames.length}
                </span>
              )}
            </button>
          ))}
        </div>

        {(activeTab === 'ranking' || activeTab === 'games') && (
          <div className="flex gap-2 mb-4 text-sm flex-wrap items-center">
            <span className="text-gray-400">기간:</span>
            <button
              onClick={() => setSelectedMonth('current')}
              className={`px-3 py-1 rounded-lg transition ${
                selectedMonth === 'current'
                  ? 'bg-orange-500 text-white'
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
            >
              이번달
            </button>
            <button
              onClick={() => setSelectedMonth('all')}
              className={`px-3 py-1 rounded-lg transition ${
                selectedMonth === 'all'
                  ? 'bg-orange-500 text-white'
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
            >
              전체
            </button>
            {availableMonths.length > 0 && (
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-gray-700 text-gray-300 rounded-lg px-2 py-1"
              >
                <option value="current">이번달</option>
                <option value="all">전체</option>
                {availableMonths.map(month => (
                  <option key={month} value={month}>{formatMonth(month)}</option>
                ))}
              </select>
            )}
          </div>
        )}

        {activeTab === 'ranking' && (
          <div className="bg-gray-800 rounded-xl overflow-hidden">
            {playerStats.length === 0 ? (
              <div className="p-8 text-center text-gray-400">
                <p className="mb-2">{selectedMonth === 'all' ? '아직 대국 기록이 없어요' : '이 기간에 대국 기록이 없어요'}</p>
                <button 
                  onClick={() => setActiveTab('games')}
                  className="text-orange-400 hover:underline"
                >
                  대국 추가하러 가기 →
                </button>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-gray-700 text-gray-300">
                        <th className="px-2 py-2 text-center">순위</th>
                        <th className="px-2 py-2 text-left">이름</th>
                        <th className="px-2 py-2 text-right">승점</th>
                        <th className="px-2 py-2 text-right">승점%</th>
                        <th className="px-2 py-2 text-right text-red-400">1%</th>
                        <th className="px-2 py-2 text-right text-red-400">12%</th>
                        <th className="px-2 py-2 text-right text-orange-400">+%</th>
                        <th className="px-2 py-2 text-right text-orange-400">-2%</th>
                        <th className="px-2 py-2 text-right text-blue-400">+3%</th>
                        <th className="px-2 py-2 text-right text-blue-400">4%</th>
                        <th className="px-2 py-2 text-right text-purple-400">토비%</th>
                        <th className="px-2 py-2 text-right text-purple-400">토비시3%</th>
                        <th className="px-2 py-2 text-right text-gray-400">1</th>
                        <th className="px-2 py-2 text-right text-gray-400">2</th>
                        <th className="px-2 py-2 text-right text-gray-400">3</th>
                        <th className="px-2 py-2 text-right text-gray-400">4</th>
                        <th className="px-2 py-2 text-right">순위%</th>
                        <th className="px-2 py-2 text-right">국수</th>
                      </tr>
                    </thead>
                    <tbody>
                      {playerStats.map((player, idx) => (
                        <tr 
                          key={player.name}
                          className={`border-t border-gray-700 ${
                            idx === 0 ? 'bg-yellow-900/30' :
                            idx === 1 ? 'bg-gray-600/30' :
                            idx === 2 ? 'bg-orange-900/30' : ''
                          }`}
                        >
                          <td className="px-2 py-2 text-center font-bold">
                            {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1}
                          </td>
                          <td className="px-2 py-2 font-medium">{player.name}</td>
                          <td className={`px-2 py-2 text-right font-bold ${
                            player.totalScore >= 0 ? 'text-orange-400' : 'text-lime-600'
                          }`}>
                            {player.totalScore >= 0 ? '+' : ''}{player.totalScore.toFixed(1)}
                          </td>
                          <td className="px-2 py-2 text-right">{player.scorePct}</td>
                          <td className="px-2 py-2 text-right text-red-400">{player.rank1Pct}</td>
                          <td className="px-2 py-2 text-right text-red-400">{player.rank12Pct}</td>
                          <td className="px-2 py-2 text-right text-orange-400">{player.plusPct}</td>
                          <td className="px-2 py-2 text-right text-orange-400">{player.minus2Pct}</td>
                          <td className="px-2 py-2 text-right text-blue-400">{player.plus3Pct}</td>
                          <td className="px-2 py-2 text-right text-blue-400">{player.rank4Pct}</td>
                          <td className="px-2 py-2 text-right text-purple-400">{player.tobiPct}</td>
                          <td className="px-2 py-2 text-right text-purple-400">{player.tobi3Pct}</td>
                          <td className="px-2 py-2 text-right text-gray-400">{player.rank1}</td>
                          <td className="px-2 py-2 text-right text-gray-400">{player.rank2}</td>
                          <td className="px-2 py-2 text-right text-gray-400">{player.rank3}</td>
                          <td className="px-2 py-2 text-right text-gray-400">{player.rank4}</td>
                          <td className="px-2 py-2 text-right">{player.avgRank}</td>
                          <td className="px-2 py-2 text-right">{player.gameCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="p-3 bg-gray-700/50 flex justify-between items-center flex-wrap gap-2">
                  <div className="text-xs text-gray-400 flex flex-wrap gap-x-4 gap-y-1">
                    <span className="text-red-400">1%/12%: 1위, 1~2위 비율</span>
                    <span className="text-orange-400">+%/-2%: 반환점↑, 반환점↓2등</span>
                    <span className="text-blue-400">+3%/4%: 반환점↑3등, 4위비율</span>
                    <span className="text-purple-400">토비: 마이너스 비율</span>
                  </div>
                  <button
                    onClick={exportRankingCSV}
                    className="text-xs bg-gray-600 hover:bg-gray-500 px-2 py-1 rounded"
                  >
                    CSV 내보내기
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'games' && (
          <div className="space-y-4">
            <div className="flex gap-2 flex-wrap">
              <button
                onClick={() => setShowAddGame(!showAddGame)}
                className="bg-orange-600 hover:bg-orange-700 px-3 py-1.5 rounded-lg text-sm font-medium"
              >
                + 대국 추가
              </button>
              {filteredGames.length > 0 && (
                <button
                  onClick={exportGamesCSV}
                  className="bg-gray-600 hover:bg-gray-500 px-3 py-1.5 rounded-lg text-sm"
                >
                  CSV 내보내기
                </button>
              )}
            </div>

            {invalidGames.length > 0 && (
              <div className="bg-red-900/30 border border-red-700 rounded-xl p-3">
                <div className="flex items-center gap-2 text-red-400 font-medium text-sm mb-2">
                  <span>⚠️ 점수 합계가 맞지 않는 대국 {invalidGames.length}건</span>
                </div>
                <div className="text-xs text-gray-300 space-y-1">
                  {invalidGames.slice(0, 5).map(game => {
                    const diffTotal = getGameDiffTotal(game);
                    return (
                      <div key={game.id}>
                        {game.date} - 합계 {diffTotal > 0 ? '+' : ''}{diffTotal.toLocaleString()}점 (0이어야 함)
                      </div>
                    );
                  })}
                  {invalidGames.length > 5 && (
                    <div className="text-gray-400">...외 {invalidGames.length - 5}건</div>
                  )}
                </div>
              </div>
            )}

            {showAddGame && (
              <div className="bg-gray-800 rounded-xl p-4">
                <h3 className="font-bold mb-3 text-sm">새 대국 기록</h3>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">날짜</label>
                    <input
                      type="date"
                      value={newGame.date}
                      onChange={e => setNewGame({...newGame, date: e.target.value})}
                      className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">대국 길이</label>
                    <select
                      value={newGame.length}
                      onChange={e => setNewGame({...newGame, length: e.target.value})}
                      className="w-full bg-gray-700 rounded px-2 py-1.5 text-sm"
                    >
                      <option>동장</option>
                      <option>남장</option>
                      <option>서장</option>
                      <option>전장</option>
                    </select>
                  </div>
                </div>

                <div className="mb-3 p-2 bg-gray-700/50 rounded text-xs text-gray-300">
                  시작 점수: {settings.startingPoint.toLocaleString()}점 기준으로 +/- 입력
                </div>
                
                <div className="space-y-2 mb-3">
                  {newGame.players.map((player, idx) => (
                    <div key={idx} className="flex gap-2 items-center">
                      <input
                        placeholder="이름"
                        value={player.name}
                        onChange={e => {
                          const players = [...newGame.players];
                          players[idx].name = e.target.value;
                          setNewGame({...newGame, players});
                        }}
                        className="flex-1 bg-gray-700 rounded px-2 py-1.5 text-sm"
                      />
                      <div className="flex items-center gap-1">
                        <span className="text-gray-400 text-sm">{settings.startingPoint.toLocaleString()}</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder="+/-"
                          value={player.diff}
                          onChange={e => {
                            const val = e.target.value;
                            if (val === '' || val === '-' || val === '+' || /^[+-]?\d+$/.test(val)) {
                              const players = [...newGame.players];
                              players[idx].diff = val;
                              setNewGame({...newGame, players});
                            }
                          }}
                          className="w-24 bg-gray-700 rounded px-2 py-1.5 text-sm text-right"
                        />
                      </div>
                      <span className={`text-xs w-16 text-right ${
                        (settings.startingPoint + (parseInt(player.diff) || 0)) >= settings.startingPoint 
                          ? 'text-orange-400' 
                          : 'text-lime-600'
                      }`}>
                        = {(settings.startingPoint + (parseInt(player.diff) || 0)).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>

                <div className={`mb-3 p-2 rounded text-sm ${
                  newGameValidation.isValid 
                    ? 'bg-orange-900/30 text-orange-400' 
                    : 'bg-red-900/30 text-red-400'
                }`}>
                  <div className="flex justify-between">
                    <span>점수 합계:</span>
                    <span className="font-bold">
                      {newGameValidation.total > 0 ? '+' : ''}{newGameValidation.total.toLocaleString()}점
                    </span>
                  </div>
                  {!newGameValidation.isValid && (
                    <div className="text-xs mt-1">합계가 0이어야 합니다</div>
                  )}
                  {newGameValidation.isValid && (
                    <div className="text-xs mt-1">✓ 점수가 정확합니다</div>
                  )}
                </div>
                
                <div className="flex gap-2 flex-wrap">
                  <button 
                    onClick={() => handleAddGame(false)} 
                    disabled={!newGameValidation.isValid}
                    className={`px-3 py-1.5 rounded text-sm ${
                      newGameValidation.isValid
                        ? 'bg-orange-600 hover:bg-orange-700'
                        : 'bg-gray-600 text-gray-400 cursor-not-allowed'
                    }`}
                  >
                    저장
                  </button>
                  {!newGameValidation.isValid && (
                    <button 
                      onClick={() => handleAddGame(true)} 
                      className="bg-yellow-600 hover:bg-yellow-700 px-3 py-1.5 rounded text-sm"
                    >
                      오류 무시하고 저장
                    </button>
                  )}
                  <button 
                    onClick={() => setShowAddGame(false)} 
                    className="bg-gray-600 hover:bg-gray-500 px-3 py-1.5 rounded text-sm"
                  >
                    취소
                  </button>
                </div>
              </div>
            )}

            {filteredGames.length === 0 ? (
              <div className="bg-gray-800 rounded-xl p-8 text-center text-gray-400">
                {selectedMonth === 'all' ? '아직 대국 기록이 없어요.' : '이 기간에 대국 기록이 없어요.'} 위 버튼을 눌러 추가해보세요!
              </div>
            ) : (
              <div className="bg-gray-800 rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-gray-700 text-gray-300">
                      <th className="px-2 py-2 text-left">날짜</th>
                      <th className="px-2 py-2 text-center">길이</th>
                      <th className="px-2 py-2 text-center">1위</th>
                      <th className="px-2 py-2 text-center">2위</th>
                      <th className="px-2 py-2 text-center">3위</th>
                      <th className="px-2 py-2 text-center">4위</th>
                      <th className="px-2 py-2 text-center w-12"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...filteredGames].sort((a, b) => b.date.localeCompare(a.date)).map(game => {
                      const sorted = [...game.players].sort((a, b) => a.rank - b.rank);
                      const diffTotal = getGameDiffTotal(game);
                      const isValid = diffTotal === 0;
                      return (
                        <tr 
                          key={game.id} 
                          className={`border-t border-gray-700 ${!isValid ? 'bg-red-900/20' : ''}`}
                        >
                          <td className="px-2 py-2">
                            {!isValid && <span className="text-red-400 mr-1">⚠️</span>}
                            {game.date}
                          </td>
                          <td className="px-2 py-2 text-center">{game.length}</td>
                          {sorted.map((p, i) => {
                            const diff = p.diff !== undefined ? p.diff : (p.score - settings.startingPoint);
                            const originalIndex = game.players.findIndex(op => op.name === p.name && op.rank === p.rank);
                            const isEditing = editingName?.gameId === game.id && editingName?.playerIndex === originalIndex;
                            
                            return (
                              <td key={i} className="px-2 py-2 text-center">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editingName.value}
                                    onChange={e => setEditingName({...editingName, value: e.target.value})}
                                    onBlur={handleSaveName}
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') handleSaveName();
                                      if (e.key === 'Escape') setEditingName(null);
                                    }}
                                    autoFocus
                                    className="w-full bg-gray-600 rounded px-1 py-0.5 text-sm text-center"
                                  />
                                ) : (
                                  <div 
                                    className="font-medium cursor-pointer hover:text-orange-400 transition"
                                    onClick={() => setEditingName({ gameId: game.id, playerIndex: originalIndex, value: p.name })}
                                    title="클릭하여 이름 수정"
                                  >
                                    {p.name}
                                  </div>
                                )}
                                <div className={`text-xs font-bold ${diff >= 0 ? 'text-orange-400' : 'text-lime-600'}`}>
                                  {formatDiff(diff)}
                                </div>
                              </td>
                            );
                          })}
                          <td className="px-2 py-2 text-center">
                            {deleteConfirm === game.id ? (
                              <div className="flex gap-1">
                                <button 
                                  onClick={() => handleDeleteGame(game.id)}
                                  className="text-red-400 hover:text-red-300 text-xs"
                                >
                                  확인
                                </button>
                                <button 
                                  onClick={() => setDeleteConfirm(null)}
                                  className="text-gray-400 hover:text-gray-300 text-xs"
                                >
                                  취소
                                </button>
                              </div>
                            ) : (
                              <button 
                                onClick={() => setDeleteConfirm(game.id)}
                                className="text-gray-500 hover:text-red-400 transition"
                              >
                                ✕
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="bg-gray-800 rounded-xl p-4">
            <h3 className="font-bold mb-4">게임 설정</h3>
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-gray-400 mb-1">시작 점수</label>
                  <input
                    type="number"
                    value={settings.startingPoint}
                    onChange={e => updateSettings({...settings, startingPoint: parseInt(e.target.value) || 0})}
                    className="w-full bg-gray-700 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-400 mb-1">플레이어 수</label>
                  <input
                    type="number"
                    value={settings.playerCount}
                    onChange={e => updateSettings({...settings, playerCount: parseInt(e.target.value) || 4})}
                    className="w-full bg-gray-700 rounded px-3 py-2"
                  />
                </div>
              </div>
              <div className="p-2 bg-gray-700/50 rounded text-xs text-gray-300">
                총 점수: {settings.startingPoint.toLocaleString()} × {settings.playerCount} = <strong>{expectedTotal.toLocaleString()}점</strong>
                <br />
                <span className="text-gray-400">* 대국 종료 후 4명 점수 합은 0이어야 합니다</span>
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">반환점</label>
                <input
                  type="number"
                  value={settings.returnPoint}
                  onChange={e => updateSettings({...settings, returnPoint: parseInt(e.target.value) || 0})}
                  className="w-full bg-gray-700 rounded px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">오카 (1등 보너스)</label>
                <input
                  type="number"
                  value={settings.oka}
                  onChange={e => updateSettings({...settings, oka: parseInt(e.target.value) || 0})}
                  className="w-full bg-gray-700 rounded px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-2">우마 (동장 기준)</label>
                <div className="grid grid-cols-4 gap-2">
                  {[1, 2, 3, 4].map(rank => (
                    <div key={rank}>
                      <label className="block text-xs text-gray-500 mb-1">{rank}위</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={settings.uma[rank]}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === '' || val === '-' || /^-?\d+$/.test(val)) {
                            updateSettings({
                              ...settings,
                              uma: {...settings.uma, [rank]: val === '' || val === '-' ? val : parseInt(val)}
                            });
                          }
                        }}
                        onBlur={e => {
                          const val = e.target.value;
                          if (val === '' || val === '-') {
                            updateSettings({
                              ...settings,
                              uma: {...settings.uma, [rank]: 0}
                            });
                          }
                        }}
                        className="w-full bg-gray-700 rounded px-2 py-1.5 text-center"
                      />
                    </div>
                  ))}
                </div>
              </div>
              <div className="pt-4 border-t border-gray-700 text-xs text-gray-400 space-y-1">
                <p>• 승점 = (기록점수 - 반환점 + 오카) / 1000 + 우마 × 대국길이배수</p>
                <p>• 대국길이 배수: 동장×1, 남장×2, 서장×3, 전장×4</p>
                <p>• 국수: 동장=0.5국, 남장=1국</p>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'backup' && (
          <div className="space-y-4">
            <div className="bg-gray-800 rounded-xl p-4">
              <h3 className="font-bold mb-3">데이터 백업</h3>
              <p className="text-sm text-gray-400 mb-4">
                JSON 파일로 모든 대국 기록과 설정을 저장할 수 있어요.
              </p>
              <button
                onClick={exportJSON}
                className="bg-orange-600 hover:bg-orange-700 px-4 py-2 rounded-lg text-sm font-medium"
              >
                📥 JSON 백업 다운로드
              </button>
            </div>

            <div className="bg-gray-800 rounded-xl p-4">
              <h3 className="font-bold mb-3">데이터 복원</h3>
              <p className="text-sm text-gray-400 mb-4">
                이전에 백업한 JSON 파일을 불러옵니다. 기존 데이터에 추가됩니다!
              </p>
              <label className="bg-orange-500 hover:bg-orange-600 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer inline-block">
                📤 JSON 파일 불러오기
                <input
                  type="file"
                  accept=".json"
                  onChange={importJSON}
                  className="hidden"
                />
              </label>
            </div>

            <div className="bg-gray-800 rounded-xl p-4">
              <h3 className="font-bold mb-3 text-red-400">위험 구역</h3>
              <p className="text-sm text-gray-400 mb-4">
                모든 대국 기록을 삭제합니다. 이 작업은 되돌릴 수 없어요!
              </p>
              <button
                onClick={clearAllData}
                className="bg-red-600 hover:bg-red-700 px-4 py-2 rounded-lg text-sm font-medium"
              >
                🗑️ 전체 데이터 삭제
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
