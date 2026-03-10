import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyCxjS6peJk_Pd4NpOZKNK62QWNXtS8mgZs",
  authDomain: "mahjongranking-sharing.firebaseapp.com",
  projectId: "mahjongranking-sharing",
  storageBucket: "mahjongranking-sharing.firebasestorage.app",
  messagingSenderId: "752600358636",
  appId: "1:752600358636:web:8220a075154f23a9808fc9",
  measurementId: "G-7786PF650G"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
