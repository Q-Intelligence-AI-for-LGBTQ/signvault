import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
import { getFirestore } from "firebase/firestore"; // Added Firestore import

const firebaseConfig = {
  apiKey: "AIzaSyBWV7EmnZXi-ZaNaJzsBV-QhiwtZPATPec",
  authDomain: "signvault-3933b.firebaseapp.com",
  projectId: "signvault-3933b",
  storageBucket: "signvault-3933b.firebasestorage.app",
  messagingSenderId: "1019223872638",
  appId: "1:1019223872638:web:f87a594aa051bb9b29b42f",
  measurementId: "G-DTSNTG9GBF"
};

// Initialize Firebase and export the instances
export const app = initializeApp(firebaseConfig);
export const analytics = getAnalytics(app);

// Initialize and export the (default) Firestore database
export const db = getFirestore(app);
