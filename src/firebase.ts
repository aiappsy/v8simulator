import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  projectId: "bizmaster-abfed",
  appId: "1:910579541086:web:07d52be167cfdbab6f80cf",
  storageBucket: "bizmaster-abfed.firebasestorage.app",
  apiKey: "AIzaSyBuSRj8GavUFeZAU0pXNEBZJbDrSJsdHhk",
  authDomain: "bizmaster-abfed.firebaseapp.com",
  messagingSenderId: "910579541086",
  measurementId: "G-T953LBTP4E"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, "bizmaster");
export default app;
