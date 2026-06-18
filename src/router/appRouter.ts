import { Router } from 'express'
import authRouter from './authRouter.js'
import jobRouter from './jobRouter.js'
import workerRouter from './workerRouter.js'

const appRouter = Router()

appRouter.use('/auth', authRouter)
appRouter.use('/jobs', jobRouter)
appRouter.use('/workers', workerRouter)

export default appRouter
