import React, { useState, useEffect } from "react";
import {
  SafeAreaView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Modal,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

type Question = {
  id: number;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
};

type QuizSession = {
  course: string;
  questions: Question[];
  currentIndex: number;
  answers: (number | null)[];
  showSolution: boolean[];
};

type QuizHistory = {
  course: string;
  score: number;
  total: number;
  date: number;
};

const OPENAI_API_KEY = "";

const STORAGE_HISTORY_KEY = "prepqa:history";
const STORAGE_SESSION_KEY = "prepqa:session";

// Popular JAMB Subjects
const POPULAR_SUBJECTS = [
  "Mathematics",
  "English Language",
  "Physics",
  "Chemistry",
  "Biology",
  "Economics",
  "Literature in English",
  "Government",
  "Commerce",
  "Accounting",
  "Geography",
  "Christian Religious Studies",
  "Islamic Religious Studies",
];

/* Helper for OpenAI */
async function callOpenAI(prompt: string): Promise<string> {
  const body = {
    model: "gpt-4o-mini",
    messages: [
      {
        role: "system",
        content: "You are an expert JAMB examination question generator. Generate questions in valid JSON format only.",
      },
      { role: "user", content: prompt },
    ],
    max_tokens: 2000,
    temperature: 0.7,
  };

  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`OpenAI error: ${resp.status} ${text}`);
  }

  const data = await resp.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

export default function PrepQAApp() {
  const [selectedCourse, setSelectedCourse] = useState<string>("");
  const [customCourse, setCustomCourse] = useState<string>("");
  const [showCourseModal, setShowCourseModal] = useState(true);
  const [session, setSession] = useState<QuizSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [score, setScore] = useState<{ correct: number; total: number } | null>(null);
  const [history, setHistory] = useState<QuizHistory[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  /* Load saved data */
  useEffect(() => {
    (async () => {
      try {
        const h = await AsyncStorage.getItem(STORAGE_HISTORY_KEY);
        const s = await AsyncStorage.getItem(STORAGE_SESSION_KEY);
        if (h) setHistory(JSON.parse(h));
        if (s) {
          const savedSession = JSON.parse(s);
          setSession(savedSession);
          setSelectedCourse(savedSession.course);
          setShowCourseModal(false);
        }
      } catch (e) {
        console.warn("Load storage error", e);
      }
    })();
  }, []);

  /* Save session automatically */
  useEffect(() => {
    if (session) {
      AsyncStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(session));
    }
  }, [session]);

  const saveHistory = async (newEntry: QuizHistory) => {
    const updated = [newEntry, ...history].slice(0, 20); // Keep last 20
    setHistory(updated);
    await AsyncStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(updated));
  };

  const generateQuestions = async (course: string) => {
    setLoading(true);
    setScore(null);

    try {
      const prompt = `Generate 10 JAMB examination questions for ${course}. 

Format as JSON array with this exact structure:
[
  {
    "question": "Question text here",
    "options": ["A. Option 1", "B. Option 2", "C. Option 3", "D. Option 4"],
    "correctAnswer": 0,
    "explanation": "Detailed explanation of why this answer is correct"
  }
]

Requirements:
- Questions should be at JAMB difficulty level
- Include 4 options (A, B, C, D)
- correctAnswer is the index (0-3) of the correct option
- Provide clear explanations
- Return ONLY the JSON array, no other text`;

      const response = await callOpenAI(prompt);

      // Parse response
      let jsonStr = response.trim();
      if (jsonStr.includes("```json")) {
        jsonStr = jsonStr.split("```json")[1].split("```")[0].trim();
      } else if (jsonStr.includes("```")) {
        jsonStr = jsonStr.split("```")[1].split("```")[0].trim();
      }

      const questions = JSON.parse(jsonStr);

      if (!Array.isArray(questions) || questions.length === 0) {
        throw new Error("Invalid questions format");
      }

      const formattedQuestions = questions.map((q, idx) => ({
        id: idx + 1,
        question: q.question,
        options: q.options,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
      }));

      setSession({
        course,
        questions: formattedQuestions,
        currentIndex: 0,
        answers: new Array(formattedQuestions.length).fill(null),
        showSolution: new Array(formattedQuestions.length).fill(false),
      });

      setShowCourseModal(false);
    } catch (e) {
      console.error(e);
      Alert.alert("Error", "Failed to generate questions. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const selectCourse = (course: string) => {
    setSelectedCourse(course);
    generateQuestions(course);
  };

  const handleCustomCourse = () => {
    if (!customCourse.trim()) {
      Alert.alert("Error", "Please enter a course name");
      return;
    }
    setSelectedCourse(customCourse);
    generateQuestions(customCourse);
    setCustomCourse("");
  };

  const selectAnswer = (optionIndex: number) => {
    if (!session) return;

    const newAnswers = [...session.answers];
    newAnswers[session.currentIndex] = optionIndex;

    setSession({ ...session, answers: newAnswers });
  };

  const toggleSolution = () => {
    if (!session) return;

    const newShowSolution = [...session.showSolution];
    newShowSolution[session.currentIndex] = !newShowSolution[session.currentIndex];

    setSession({ ...session, showSolution: newShowSolution });
  };

  const nextQuestion = () => {
    if (!session) return;

    if (session.currentIndex < session.questions.length - 1) {
      setSession({ ...session, currentIndex: session.currentIndex + 1 });
    }
  };

  const previousQuestion = () => {
    if (!session) return;

    if (session.currentIndex > 0) {
      setSession({ ...session, currentIndex: session.currentIndex - 1 });
    }
  };

  const calculateScore = async () => {
    if (!session) return;

    let correct = 0;
    session.answers.forEach((answer, idx) => {
      if (answer === session.questions[idx].correctAnswer) {
        correct++;
      }
    });

    const scoreData = { correct, total: session.questions.length };
    setScore(scoreData);

    // Save to history
    await saveHistory({
      course: session.course,
      score: correct,
      total: session.questions.length,
      date: Date.now(),
    });

    // Clear saved session
    await AsyncStorage.removeItem(STORAGE_SESSION_KEY);
  };

  const resetQuiz = () => {
    setSession(null);
    setScore(null);
    setShowCourseModal(true);
  };

  const renderCourseSelection = () => (
    <Modal visible={showCourseModal} animationType="slide" transparent={true}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>Select Your Course</Text>
          <Text style={styles.modalSubtitle}>Choose a subject to practice for JAMB</Text>

          <ScrollView style={styles.courseList}>
            {POPULAR_SUBJECTS.map((subject) => (
              <TouchableOpacity
                key={subject}
                style={styles.courseButton}
                onPress={() => selectCourse(subject)}
                disabled={loading}
              >
                <Text style={styles.courseButtonText}>{subject}</Text>
              </TouchableOpacity>
            ))}

            <View style={styles.customCourseSection}>
              <Text style={styles.customCourseLabel}>Or enter custom course:</Text>
              <TextInput
                value={customCourse}
                onChangeText={setCustomCourse}
                placeholder="e.g., Agricultural Science"
                style={styles.customCourseInput}
                placeholderTextColor="#999"
              />
              <TouchableOpacity
                style={styles.customCourseButton}
                onPress={handleCustomCourse}
                disabled={loading}
              >
                <Text style={styles.customCourseButtonText}>Start Practice</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>

          {loading && (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#4CAF50" />
              <Text style={styles.loadingText}>Generating questions...</Text>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );

  const renderQuestion = () => {
    if (!session) return null;

    const currentQ = session.questions[session.currentIndex];
    const userAnswer = session.answers[session.currentIndex];
    const showSol = session.showSolution[session.currentIndex];
    const isAnswered = userAnswer !== null;

    return (
      <View style={styles.questionContainer}>
        <View style={styles.questionHeader}>
          <Text style={styles.courseLabel}>{session.course}</Text>
          <Text style={styles.questionNumber}>
            Question {session.currentIndex + 1} of {session.questions.length}
          </Text>
        </View>

        <Text style={styles.questionText}>{currentQ.question}</Text>

        <View style={styles.optionsContainer}>
          {currentQ.options.map((option, idx) => {
            const isSelected = userAnswer === idx;
            const isCorrect = idx === currentQ.correctAnswer;
            const showCorrectness = showSol && isAnswered;

            let buttonStyle = [styles.optionButton];
            if (isSelected) {
              buttonStyle.push(styles.optionButtonSelected);
            }
            if (showCorrectness && isCorrect) {
              buttonStyle.push(styles.optionButtonCorrect);
            }
            if (showCorrectness && isSelected && !isCorrect) {
              buttonStyle.push(styles.optionButtonWrong);
            }

            return (
              <TouchableOpacity key={idx} style={buttonStyle} onPress={() => selectAnswer(idx)}>
                <Text style={styles.optionText}>{option}</Text>
                {showCorrectness && isCorrect && <Text style={styles.correctIcon}>✓</Text>}
                {showCorrectness && isSelected && !isCorrect && <Text style={styles.wrongIcon}>✗</Text>}
              </TouchableOpacity>
            );
          })}
        </View>

        {isAnswered && (
          <TouchableOpacity style={styles.solutionButton} onPress={toggleSolution}>
            <Text style={styles.solutionButtonText}>{showSol ? "Hide Solution" : "Show Solution"}</Text>
          </TouchableOpacity>
        )}

        {showSol && (
          <View style={styles.solutionContainer}>
            <Text style={styles.solutionTitle}>Explanation:</Text>
            <Text style={styles.solutionText}>{currentQ.explanation}</Text>
          </View>
        )}

        <View style={styles.navigationButtons}>
          <TouchableOpacity
            style={[styles.navButton, session.currentIndex === 0 && styles.navButtonDisabled]}
            onPress={previousQuestion}
            disabled={session.currentIndex === 0}
          >
            <Text style={styles.navButtonText}>Previous</Text>
          </TouchableOpacity>

          {session.currentIndex === session.questions.length - 1 ? (
            <TouchableOpacity style={styles.submitButton} onPress={calculateScore}>
              <Text style={styles.submitButtonText}>Submit & See Score</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.navButton} onPress={nextQuestion}>
              <Text style={styles.navButtonText}>Next</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const renderScore = () => {
    if (!score || !session) return null;

    const percentage = (score.correct / score.total) * 100;

    return (
      <View style={styles.scoreContainer}>
        <Text style={styles.scoreTitle}>Quiz Complete! 🎉</Text>
        <Text style={styles.scoreText}>
          You scored {score.correct} out of {score.total}
        </Text>
        <Text style={styles.scorePercentage}>{percentage.toFixed(1)}%</Text>

        <View style={styles.scoreActions}>
          <TouchableOpacity style={styles.scoreButton} onPress={() => generateQuestions(session.course)}>
            <Text style={styles.scoreButtonText}>Practice Again</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.scoreButton, styles.scoreButtonSecondary]} onPress={resetQuiz}>
            <Text style={styles.scoreButtonTextSecondary}>Change Course</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.scoreButton, styles.scoreButtonTertiary]} onPress={() => setShowHistory(true)}>
            <Text style={styles.scoreButtonTextSecondary}>View History</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderHistory = () => (
    <Modal visible={showHistory} animationType="slide" transparent={true}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.historyHeader}>
            <Text style={styles.modalTitle}>Practice History</Text>
            <TouchableOpacity onPress={() => setShowHistory(false)}>
              <Text style={styles.closeButton}>Close</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.historyList}>
            {history.length > 0 ? (
              history.map((item, idx) => {
                const percentage = (item.score / item.total) * 100;
                return (
                  <View key={idx} style={styles.historyItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.historyCourse}>{item.course}</Text>
                      <Text style={styles.historyDate}>{new Date(item.date).toLocaleDateString()}</Text>
                    </View>
                    <View style={styles.historyScore}>
                      <Text style={styles.historyScoreText}>
                        {item.score}/{item.total}
                      </Text>
                      <Text style={styles.historyPercentage}>{percentage.toFixed(0)}%</Text>
                    </View>
                  </View>
                );
              })
            ) : (
              <Text style={styles.emptyHistory}>No practice history yet.</Text>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Prep Question Analysis</Text>
        <Text style={styles.headerSubtitle}>JAMB Preparation Assistant</Text>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 20 }}>
        {session && !score && (
          <View style={styles.actionRow}>
            <TouchableOpacity style={styles.changeCourseButton} onPress={() => setShowCourseModal(true)}>
              <Text style={styles.changeCourseButtonText}>Change Course</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.historyButton} onPress={() => setShowHistory(true)}>
              <Text style={styles.historyButtonText}>History</Text>
            </TouchableOpacity>
          </View>
        )}

        {score ? renderScore() : renderQuestion()}
      </ScrollView>

      {renderCourseSelection()}
      {renderHistory()}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f1f7ff",
  },
  header: {
    backgroundColor: "#4CAF50",
    padding: 20,
    paddingTop: 10,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: "800",
    color: "#fff",
  },
  headerSubtitle: {
    fontSize: 14,
    color: "#fff",
    opacity: 0.9,
    marginTop: 4,
  },
  content: {
    flex: 1,
    padding: 16,
  },
  actionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  changeCourseButton: {
    backgroundColor: "#fff",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#4CAF50",
    flex: 1,
    marginRight: 8,
  },
  changeCourseButtonText: {
    color: "#4CAF50",
    fontWeight: "700",
    fontSize: 14,
    textAlign: "center",
  },
  historyButton: {
    backgroundColor: "#2196F3",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
  },
  historyButtonText: {
    color: "#fff",
    fontWeight: "700",
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalContent: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 20,
    width: "90%",
    maxHeight: "80%",
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: "800",
    color: "#032b56",
    marginBottom: 8,
  },
  modalSubtitle: {
    fontSize: 14,
    color: "#56779a",
    marginBottom: 20,
  },
  courseList: {
    maxHeight: 400,
  },
  courseButton: {
    backgroundColor: "#f5faff",
    padding: 16,
    borderRadius: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#d6e9ff",
  },
  courseButtonText: {
    fontSize: 16,
    color: "#0b4f9f",
    fontWeight: "600",
  },
  customCourseSection: {
    marginTop: 20,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: "#d6e9ff",
  },
  customCourseLabel: {
    fontSize: 14,
    color: "#56779a",
    marginBottom: 10,
  },
  customCourseInput: {
    borderWidth: 1,
    borderColor: "#d6e9ff",
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 10,
    backgroundColor: "#f5faff",
  },
  customCourseButton: {
    backgroundColor: "#4CAF50",
    padding: 14,
    borderRadius: 10,
    alignItems: "center",
  },
  customCourseButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "700",
  },
  loadingContainer: {
    marginTop: 20,
    alignItems: "center",
  },
  loadingText: {
    marginTop: 10,
    color: "#56779a",
    fontSize: 14,
  },
  questionContainer: {
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 20,
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowRadius: 6,
  },
  questionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  courseLabel: {
    fontSize: 14,
    color: "#4CAF50",
    fontWeight: "700",
  },
  questionNumber: {
    fontSize: 14,
    color: "#56779a",
  },
  questionText: {
    fontSize: 18,
    color: "#032b56",
    marginBottom: 20,
    lineHeight: 26,
    fontWeight: "600",
  },
  optionsContainer: {
    marginBottom: 20,
  },
  optionButton: {
    backgroundColor: "#f5faff",
    padding: 16,
    borderRadius: 10,
    marginBottom: 10,
    borderWidth: 2,
    borderColor: "#d6e9ff",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  optionButtonSelected: {
    borderColor: "#4CAF50",
    backgroundColor: "#e8f5e9",
  },
  optionButtonCorrect: {
    borderColor: "#4CAF50",
    backgroundColor: "#c8e6c9",
  },
  optionButtonWrong: {
    borderColor: "#f44336",
    backgroundColor: "#ffcdd2",
  },
  optionText: {
    fontSize: 16,
    color: "#032b56",
    flex: 1,
  },
  correctIcon: {
    fontSize: 20,
    color: "#4CAF50",
    fontWeight: "800",
  },
  wrongIcon: {
    fontSize: 20,
    color: "#f44336",
    fontWeight: "800",
  },
  solutionButton: {
    backgroundColor: "#2196F3",
    padding: 14,
    borderRadius: 10,
    alignItems: "center",
    marginBottom: 16,
  },
  solutionButtonText: {
    color: "#fff",
    fontSize: 15,
    fontWeight: "700",
  },
  solutionContainer: {
    backgroundColor: "#fff3cd",
    padding: 16,
    borderRadius: 10,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: "#ffc107",
  },
  solutionTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#856404",
    marginBottom: 8,
  },
  solutionText: {
    fontSize: 14,
    color: "#856404",
    lineHeight: 20,
  },
  navigationButtons: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
  },
  navButton: {
    backgroundColor: "#4CAF50",
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 10,
    flex: 0.48,
  },
  navButtonDisabled: {
    backgroundColor: "#ccc",
  },
  navButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  submitButton: {
    backgroundColor: "#FF9800",
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 10,
    flex: 0.48,
  },
  submitButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  scoreContainer: {
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 30,
    alignItems: "center",
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowRadius: 6,
  },
  scoreTitle: {
    fontSize: 26,
    fontWeight: "800",
    color: "#032b56",
    marginBottom: 20,
  },
  scoreText: {
    fontSize: 18,
    color: "#56779a",
    marginBottom: 10,
  },
  scorePercentage: {
    fontSize: 56,
    fontWeight: "800",
    color: "#4CAF50",
    marginBottom: 30,
  },
  scoreActions: {
    width: "100%",
  },
  scoreButton: {
    backgroundColor: "#4CAF50",
    padding: 16,
    borderRadius: 10,
    alignItems: "center",
    marginBottom: 10,
  },
  scoreButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "700",
  },
  scoreButtonSecondary: {
    backgroundColor: "#fff",
    borderWidth: 2,
    borderColor: "#4CAF50",
  },
  scoreButtonTextSecondary: {
    color: "#4CAF50",
    fontSize: 16,
    fontWeight: "700",
  },
  scoreButtonTertiary: {
    backgroundColor: "#fff",
    borderWidth: 2,
    borderColor: "#2196F3",
  },
  historyHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 20,
  },
  closeButton: {
    fontSize: 16,
    color: "#4CAF50",
    fontWeight: "700",
  },
  historyList: {
    maxHeight: 400,
  },
  historyItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    backgroundColor: "#f5faff",
    borderRadius: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#d6e9ff",
  },
  historyCourse: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0b4f9f",
  },
  historyDate: {
    fontSize: 12,
    color: "#56779a",
    marginTop: 4,
  },
  historyScore: {
    alignItems: "flex-end",
  },
  historyScoreText: {
    fontSize: 16,
    fontWeight: "700",
    color: "#032b56",
  },
  historyPercentage: {
    fontSize: 18,
    fontWeight: "800",
    color: "#4CAF50",
    marginTop: 4,
  },
  emptyHistory: {
    textAlign: "center",
    color: "#56779a",
    fontSize: 14,
    marginTop: 20,
  },
});