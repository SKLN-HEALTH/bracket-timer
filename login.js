function showError(msg){const el=document.getElementById('error');el.textContent=msg;el.style.display='block';setTimeout(()=>el.style.display='none',5000)}
function showSuccess(msg){const el=document.getElementById('success');el.textContent=msg;el.style.display='block';setTimeout(()=>el.style.display='none',5000)}
function showRegister(){document.getElementById('loginForm').style.display='none';document.getElementById('registerForm').style.display='block';document.getElementById('forgotForm').style.display='none'}
function showLogin(){document.getElementById('loginForm').style.display='block';document.getElementById('registerForm').style.display='none';document.getElementById('forgotForm').style.display='none'}
function showForgot(){document.getElementById('loginForm').style.display='none';document.getElementById('registerForm').style.display='none';document.getElementById('forgotForm').style.display='block'}

async function login(){
const email=document.getElementById('email').value;
const password=document.getElementById('password').value;
if(!email||!password){showError('Введите email и пароль');return}
try{
await auth.signInWithEmailAndPassword(email,password);
const userDoc=await db.collection('users').doc(auth.currentUser.uid).get();
if(userDoc.exists&&userDoc.data().blocked){await auth.signOut();showError('Аккаунт заблокирован');return}
await db.collection('users').doc(auth.currentUser.uid).update({lastLogin:firebase.firestore.FieldValue.serverTimestamp(),lastLoginDevice:navigator.userAgent});
window.location.href='index.html';
}catch(error){showError(getErrorMessage(error.code))}
}

async function register(){
const email=document.getElementById('regEmail').value;
const password=document.getElementById('regPassword').value;
const password2=document.getElementById('regPassword2').value;
if(!email||!password){showError('Введите email и пароль');return}
if(password!==password2){showError('Пароли не совпадают');return}
if(password.length<6){showError('Пароль минимум 6 символов');return}
try{
const cred=await auth.createUserWithEmailAndPassword(email,password);
await db.collection('users').doc(cred.user.uid).set({email,createdAt:firebase.firestore.FieldValue.serverTimestamp(),lastLogin:firebase.firestore.FieldValue.serverTimestamp(),lastLoginDevice:navigator.userAgent,role:'user',blocked:false});
showSuccess('Аккаунт создан!');
setTimeout(()=>window.location.href='index.html',1000);
}catch(error){showError(getErrorMessage(error.code))}
}

async function sendResetRequest(){
const email=document.getElementById('forgotEmail').value;
const lastLoginDate=document.getElementById('lastLoginDate').value;
const description=document.getElementById('forgotDescription').value;
if(!email){showError('Введите email');return}
if(!lastLoginDate){showError('Укажите дату последнего входа');return}
try{
await db.collection('tickets').add({type:'password_reset',email,lastLoginDate,description,status:'open',createdAt:firebase.firestore.FieldValue.serverTimestamp(),userId:auth.currentUser?.uid||'anonymous'});
showSuccess('Запрос отправлен админу');
setTimeout(()=>showLogin(),2000);
}catch(error){showError('Ошибка: '+error.message)}
}

function getErrorMessage(code){
const m={'auth/user-not-found':'Пользователь не найден','auth/wrong-password':'Неверный пароль','auth/email-already-in-use':'Email уже зарегистрирован','auth/weak-password':'Слишком слабый пароль','auth/invalid-email':'Неверный email','auth/too-many-requests':'Слишком много попыток'};
return m[code]||'Ошибка: '+code;
}

auth.onAuthStateChanged(user=>{
if(user){db.collection('users').doc(user.uid).get().then(doc=>{if(doc.exists&&doc.data().blocked){auth.signOut();showError('Аккаунт заблокирован')}else if(window.location.pathname.includes('login')){window.location.href='index.html'}})}
});
