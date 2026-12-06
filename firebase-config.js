const firebaseConfig = {
  apiKey: "AIzaSyCqatzyTYNxTZPGrtgKFOWo3W8hf9z16EsЬ",
  authDomain: "bracestimer.firebaseapp.com",
  projectId: "bracestimer",
  storageBucket: "bracestimer.firebasestorage.app",
  messagingSenderId: "358303135259",
  appId: "1:358303135259:web:085368d69b17b1ecb9eabe"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
