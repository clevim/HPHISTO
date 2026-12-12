/* Ponto de entrada — monta o app (antes ficava inline no index.html) */
const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<ToastProvider><StoreProvider><App /></StoreProvider></ToastProvider>);
